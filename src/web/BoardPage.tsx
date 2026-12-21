import { ArrowUpRight, CalendarClock, Circle, Diamond, Eraser, Hand, ListPlus, Menu, Minus, MousePointer2, PaintBucket, Pencil, Plus, Scan, Slash, Square, SquarePlus, Trash2, Type } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { z } from 'zod';
import {
  boardItemIdSchema,
  boardItemSchema,
  CARD_DEFAULT,
  cardIdOf,
  inkColorSchema,
  inkColors,
  isSettled,
  shapeKinds,
  TITLE_MAX,
  type BoardItem,
  type BoardItemId,
  type Card,
  type InkColor,
  type ShapeKind,
  type TaskId,
} from '../domain/index.ts';
import type { TaskView } from '../service/index.ts';
import { patchBoard, placeOnBoard, useActions } from './actions.tsx';
import { BoardWorld, CardShadow, cardSize, paperStyle, ShapeDrawing, type BoardInteraction } from './BoardCanvas.tsx';
import { BoardFind } from './BoardFind.tsx';
import {
  cameraStore,
  cardAround,
  fitting,
  itemBounds,
  storedJson,
  TEXT_PX,
  toWorld,
  useCamera,
  useSize,
  zoomAt,
  type Point,
  type Size,
} from './boardView.ts';
import { useClickOutside } from './clickOutside.ts';
import { useClock } from './clock.tsx';
import { destinationFields, destinationSchema, putLabels, puts, splitSchedule, type Destination } from './destination.ts';
import type { Model } from './model.ts';
import { hint, type ShortcutId } from './shortcuts.ts';
import { TaskEditor, type EditorFocus } from './TaskEditor.tsx';
import { formatSchedule, parseWhen } from './when.ts';

type Tool = 'select' | 'hand' | 'task' | 'text' | 'pen' | 'eraser' | ShapeKind;

const isShapeTool = (tool: Tool): tool is ShapeKind => (shapeKinds as readonly string[]).includes(tool);
const isBoxed = (shape: ShapeKind): boolean => shape !== 'line' && shape !== 'arrow';

export type BoardKeys = Partial<Record<ShortcutId, () => void>>;

const PEN_WIDTHS = [2, 4, 8] as const;
const textSizeSchema = z.enum(['s', 'm', 'l']);

/** How new things on the board look, and where new tasks go. Kept per device, like the view. */
const prefsSchema = z.object({
  destination: destinationSchema,
  color: inkColorSchema,
  penWidth: z.number().min(1).max(40),
  textSize: textSizeSchema,
  filled: z.boolean().default(false),
});
type Prefs = z.infer<typeof prefsSchema>;
const PREFS_KEY = 'todo-app.board.prefs';
const DEFAULT_PREFS: Prefs = { destination: { put: 'next', listId: null }, color: 'ink', penWidth: 2, textSize: 'm', filled: false };

const usePrefs = () => {
  const [prefs, setPrefs] = useState<Prefs>(() => {
    const stored = storedJson(PREFS_KEY, prefsSchema);
    return stored.kind === 'found' ? stored.value : DEFAULT_PREFS;
  });
  useEffect(() => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)), [prefs]);
  return [prefs, (change: Partial<Prefs>) => setPrefs((p) => ({ ...p, ...change }))] as const;
};

const newId = (): BoardItemId => boardItemIdSchema.parse(crypto.randomUUID());

/** Drawn points are kept to a tenth of a pixel; finer than that is noise. */
const round = (n: number): number => Math.round(n * 10) / 10;

const topZ = (items: readonly BoardItem[]): number => Math.max(0, ...items.map((i) => i.z)) + 1;

/** What a pointer is doing on the board, from press to release. */
type Gesture =
  | { readonly kind: 'pan'; readonly from: Point; readonly camera: { cx: number; cy: number } }
  | { readonly kind: 'pinch' }
  | { readonly kind: 'move'; readonly from: Point; readonly ids: ReadonlySet<BoardItemId>; readonly clicked: BoardItemId; readonly additive: boolean }
  | { readonly kind: 'marquee'; readonly from: Point; readonly additive: boolean }
  | { readonly kind: 'draw'; readonly points: number[] }
  | { readonly kind: 'erase'; readonly hits: Set<BoardItemId> }
  | { readonly kind: 'resize'; readonly from: Point; readonly item: Card | Shape }
  | { readonly kind: 'shape'; readonly shape: ShapeKind; readonly from: Point };

type Shape = Extract<BoardItem, { kind: 'shape' }>;
type ShapeDraft = Pick<Shape, 'shape' | 'x' | 'y' | 'w' | 'h'>;

/** A drawn shape from where the pointer went down to where it is. Shift keeps boxes square and lines at 45° steps. */
const shapeBetween = (shape: ShapeKind, from: Point, to: Point, constrain: boolean): ShapeDraft => {
  let [w, h] = [to.x - from.x, to.y - from.y];
  if (constrain && isBoxed(shape)) {
    const side = Math.max(Math.abs(w), Math.abs(h));
    [w, h] = [Math.sign(w || 1) * side, Math.sign(h || 1) * side];
  } else if (constrain) {
    const step = Math.PI / 4;
    const angle = Math.round(Math.atan2(h, w) / step) * step;
    const length = Math.hypot(w, h);
    [w, h] = [Math.cos(angle) * length, Math.sin(angle) * length];
  }
  return { shape, x: from.x, y: from.y, w, h };
};

/** Boxes are kept from their top left corner; lines keep their direction. */
const settled = ({ shape, x, y, w, h }: ShapeDraft): ShapeDraft =>
  isBoxed(shape)
    ? { shape, x: round(Math.min(x, x + w)), y: round(Math.min(y, y + h)), w: round(Math.abs(w)), h: round(Math.abs(h)) }
    : { shape, x: round(x), y: round(y), w: round(w), h: round(h) };

/** What Copy puts on the clipboard: whole items, as stored. */
const CLIPBOARD_TYPE = 'application/x-todo-board';
const clipboardSchema = z.object({ items: z.array(boardItemSchema).min(1) });
type Clipboard = z.infer<typeof clipboardSchema>;

/** Text other apps get when board items are pasted into them. */
const plainText = (items: readonly BoardItem[], model: Model): string =>
  items
    .flatMap((i) => (i.kind === 'card' ? [model.byId.get(i.taskId)?.task.title ?? ''] : i.kind === 'text' ? [i.text] : []))
    .filter((t) => t !== '')
    .join('\n');

type TextDraft = {
  /** `null`: new text. */
  readonly id: BoardItemId | null;
  readonly at: Point;
  readonly text: string;
  readonly size: z.infer<typeof textSizeSchema>;
  readonly color: InkColor;
};


/** Typing a new task right on the board. Enter adds it and starts the next one under it. */
const NewTaskInput = ({
  at,
  destination,
  model,
  onAdded,
  onClose,
}: {
  at: Point;
  destination: Destination;
  model: Model;
  onAdded: (next: Point) => void;
  onClose: () => void;
}) => {
  const actions = useActions();
  const { now } = useClock();
  const [text, setText] = useState('');
  const typed = destination.put === 'maybe' ? { title: text, when: null } : splitSchedule(text);
  const when = typed.when === null ? ({ kind: 'empty' } as const) : parseWhen(typed.when, now);
  const list = destination.listId === null ? undefined : model.listsById.get(destination.listId);

  const submit = (): boolean => {
    const title = typed.title.trim();
    if (title === '' || when.kind === 'invalid') return false;
    actions.createBoardTask.mutate({
      task: { title: title.slice(0, TITLE_MAX), ...destinationFields(destination.put, list?.id ?? null, when.kind === 'valid' ? when.schedule : null) },
      x: at.x,
      y: at.y,
    });
    setText('');
    return true;
  };

  return (
    <div className="board-new-task" style={{ left: at.x, top: at.y, width: CARD_DEFAULT.w }} onPointerDown={(e) => e.stopPropagation()}>
      <textarea
        autoFocus
        aria-label="New task on the board"
        placeholder="New task…"
        value={text}
        rows={2}
        onChange={(e) => setText(e.target.value.replace(/\n/g, ''))}
        onBlur={() => {
          submit();
          onClose();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (submit()) onAdded({ x: at.x, y: at.y + CARD_DEFAULT.h + 16 });
          }
          if (e.key === 'Escape') {
            e.stopPropagation();
            setText('');
            onClose();
          }
        }}
      />
      <span className="board-new-hint">
        {when.kind === 'valid' ? (
          <>
            <CalendarClock size={12} /> {formatSchedule(when.schedule, now)}
          </>
        ) : when.kind === 'invalid' ? (
          <span className="is-invalid">{when.reason}</span>
        ) : (
          <>
            Goes to {putLabels[destination.put]}
            {list !== undefined && ` · ${list.name}`} · <kbd>@</kbd> time
          </>
        )}
      </span>
    </div>
  );
};

/** Writing on the board. Leaving the field keeps the text; emptying it takes the text away. */
const TextInput = ({ draft, onChange, onDone }: { draft: TextDraft; onChange: (text: string) => void; onDone: () => void }) => {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    el.style.height = '0';
    el.style.height = `${el.scrollHeight}px`;
    el.style.width = '0';
    el.style.width = `${Math.max(el.scrollWidth + 4, 40)}px`;
  }, [draft.text]);
  return (
    <textarea
      ref={ref}
      autoFocus
      className={`board-text-input c-${draft.color}`}
      aria-label="Text on the board"
      placeholder="Text"
      wrap="off"
      style={{ left: draft.at.x, top: draft.at.y, fontSize: TEXT_PX[draft.size] }}
      value={draft.text}
      onPointerDown={(e) => e.stopPropagation()}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onDone}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
          e.stopPropagation();
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
};

/** Where new tasks go: a status and a list, each one press away. */
const DestinationPicker = ({ prefs, model, onChange }: { prefs: Prefs; model: Model; onChange: (d: Destination) => void }) => {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useClickOutside(open, (target) => box.current?.contains(target) === true, () => setOpen(false));
  const { put, listId } = prefs.destination;
  const list = listId === null ? undefined : model.listsById.get(listId);
  return (
    <div className="board-destination" ref={box}>
      <button type="button" className="board-chip" aria-expanded={open} onClick={() => setOpen((o) => !o)} title="Where tasks you add on the board go">
        New tasks go to <strong>{putLabels[put]}</strong>
        {list !== undefined && (
          <>
            {' · '}
            <span className={`list-dot c-${list.color}`} /> <strong>{list.name}</strong>
          </>
        )}
      </button>
      {open && (
        <div className="board-popover" role="dialog" aria-label="Where new tasks go">
          <div className="board-popover-row" role="radiogroup" aria-label="Status">
            {puts.map((p) => (
              <button key={p} type="button" role="radio" aria-checked={p === put} className="board-choice" onClick={() => onChange({ put: p, listId: list?.id ?? null })}>
                {putLabels[p]}
              </button>
            ))}
          </div>
          <div className="board-popover-row" role="radiogroup" aria-label="List">
            <button type="button" role="radio" aria-checked={list === undefined} className="board-choice" onClick={() => onChange({ put, listId: null })}>
              No list
            </button>
            {model.lists.map((l) => (
              <button key={l.id} type="button" role="radio" aria-checked={l.id === list?.id} className="board-choice" onClick={() => onChange({ put, listId: l.id })}>
                <span className={`list-dot c-${l.color}`} /> {l.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

const tools: readonly { readonly tool: Tool; readonly label: string; readonly key: ShortcutId; readonly icon: React.ReactNode }[] = [
  { tool: 'select', label: 'Select', key: 'boardSelect', icon: <MousePointer2 size={16} /> },
  { tool: 'hand', label: 'Move around', key: 'boardHand', icon: <Hand size={16} /> },
  { tool: 'task', label: 'New task', key: 'boardTask', icon: <SquarePlus size={16} /> },
  { tool: 'text', label: 'Text', key: 'boardText', icon: <Type size={16} /> },
  { tool: 'rectangle', label: 'Rectangle', key: 'boardRectangle', icon: <Square size={16} /> },
  { tool: 'diamond', label: 'Diamond', key: 'boardDiamond', icon: <Diamond size={16} /> },
  { tool: 'ellipse', label: 'Ellipse', key: 'boardEllipse', icon: <Circle size={16} /> },
  { tool: 'arrow', label: 'Arrow', key: 'boardArrow', icon: <ArrowUpRight size={16} /> },
  { tool: 'line', label: 'Line', key: 'boardLine', icon: <Slash size={16} /> },
  { tool: 'pen', label: 'Draw', key: 'boardPen', icon: <Pencil size={16} /> },
  { tool: 'eraser', label: 'Eraser', key: 'boardEraser', icon: <Eraser size={16} /> },
];

/** Which item a pointer landed on, if any. Strokes are hit along their line, not their whole box. */
const itemAt = (target: EventTarget | null): BoardItemId | null => {
  if (!(target instanceof Element)) return null;
  const el = target.closest<HTMLElement>('[data-item-id]');
  return el === null ? null : (el.dataset['itemId'] as BoardItemId);
};

export const BoardPage = ({
  model,
  keys,
  onMenu,
  onDoneThen,
  onOpenTask,
}: {
  model: Model;
  /** The board's keys, read by the app's one key handler while the board is open. */
  keys: { current: BoardKeys };
  onMenu: () => void;
  onDoneThen: (view: TaskView, placed: (added: TaskId) => void) => void;
  onOpenTask: (id: TaskId) => void;
}) => {
  const actions = useActions();
  const camera = useCamera();
  const viewport = useRef<HTMLDivElement>(null);
  const size = useSize(viewport);
  const [prefs, setPrefs] = usePrefs();
  const [tool, setTool] = useState<Tool>('select');
  const [selected, setSelected] = useState<ReadonlySet<BoardItemId>>(new Set());
  const [moving, setMoving] = useState<BoardInteraction['moving']>(null);
  const [resizing, setResizing] = useState<BoardInteraction['resizing']>(null);
  const [marquee, setMarquee] = useState<{ from: Point; to: Point } | null>(null);
  const [liveStroke, setLiveStroke] = useState<readonly number[] | null>(null);
  const [liveShape, setLiveShape] = useState<ShapeDraft | null>(null);
  const [erasing, setErasing] = useState<ReadonlySet<BoardItemId>>(new Set());
  const [textDraft, setTextDraft] = useState<TextDraft | null>(null);
  const [newTaskAt, setNewTaskAt] = useState<Point | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState<BoardItemId | null>(null);
  const [confirmingSelection, setConfirmingSelection] = useState(false);
  const [editing, setEditing] = useState<{ id: TaskId; focus: EditorFocus } | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [finding, setFinding] = useState(false);
  /** A task picked to go on the board, following the pointer until a click puts it down. */
  const [placing, setPlacing] = useState<{ readonly id: TaskId; readonly pointer: Point | null } | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, Point>());
  const pinchStart = useRef<{ distance: number; mid: Point; camera: typeof camera } | null>(null);
  const lastPointer = useRef<Point | null>(null);
  const nonce = useRef(0);

  const items = model.board;
  const byId = new Map(items.map((i) => [i.id, i]));
  const finishedCards = items.filter((i): i is Card => i.kind === 'card' && isSettled(model.byId.get(i.taskId)?.status.kind ?? 'open'));

  // Items that are gone (taken off elsewhere, or undone) can't stay selected.
  useEffect(() => {
    setSelected((s) => ([...s].every((id) => byId.has(id)) ? s : new Set([...s].filter((id) => byId.has(id)))));
  }, [items]);

  const local = (e: { clientX: number; clientY: number }): Point => {
    const rect = viewport.current?.getBoundingClientRect();
    return { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) };
  };
  const world = (screen: Point): Point => toWorld(cameraStore.get(), size, screen);

  const open = (id: TaskId) => {
    nonce.current += 1;
    setEditing({ id, focus: { intent: 'none', nonce: nonce.current } });
  };

  const removeItems = (ids: readonly BoardItemId[]) => {
    if (ids.length === 0) return;
    const gone = new Set(ids);
    patchBoard((all) => all.filter((i) => !gone.has(i.id)));
    actions.removeBoardItems.mutate({ ids: [...gone] });
    setSelected(new Set());
    setConfirmingSelection(false);
    setConfirmingRemove(null);
  };

  const unfinishedIn = (ids: Iterable<BoardItemId>): number =>
    [...ids].filter((id) => {
      const item = byId.get(id);
      return item?.kind === 'card' && !isSettled(model.byId.get(item.taskId)?.status.kind ?? 'open');
    }).length;

  /** Finished tasks, drawings and text go at once; an unfinished task asks first. */
  const removeSelection = () => {
    if (selected.size === 0) return;
    if (unfinishedIn(selected) > 0) setConfirmingSelection(true);
    else removeItems([...selected]);
  };

  const commitText = () => {
    if (textDraft === null) return;
    const text = textDraft.text.trim();
    setTextDraft(null);
    if (textDraft.id === null) {
      if (text === '') return;
      const item = { id: newId(), kind: 'text', x: round(textDraft.at.x), y: round(textDraft.at.y), text, size: textDraft.size, color: textDraft.color } as const;
      patchBoard((all) => [...all, { ...item, z: topZ(all) }]);
      actions.addBoardItem.mutate(item);
    } else if (text === '') {
      removeItems([textDraft.id]);
    } else {
      const id = textDraft.id;
      patchBoard((all) => all.map((i) => (i.id === id && i.kind === 'text' ? { ...i, text, size: textDraft.size, color: textDraft.color } : i)));
      actions.editBoardText.mutate({ id, text, size: textDraft.size, color: textDraft.color });
    }
  };

  const startNewTask = (at: Point) => {
    setSelected(new Set());
    setNewTaskAt(at);
  };

  const find = () => {
    setPlacing(null);
    setNewTaskAt(null);
    setFinding(true);
  };

  const placingView = placing === null ? undefined : model.byId.get(placing.id);
  /** Where the task being placed would land: under the pointer, or in the middle when the pointer is elsewhere. */
  const placingAt = (view: TaskView, pointer: Point | null): Point =>
    cardAround(world(pointer ?? { x: size.width / 2, y: size.height / 2 }), cardSize(model, view).w);

  const putDown = (pointer: Point | null) => {
    if (placingView === undefined) return setPlacing(null);
    placeOnBoard(actions, placingView.task.id, placingAt(placingView, pointer));
    setSelected(new Set([cardIdOf(placingView.task.id)]));
    setPlacing(null);
  };

  const toolKey = (next: Tool) => () => {
    setTool(next);
    setPlacing(null);
    if (next === 'task') startNewTask(world(lastPointer.current ?? { x: size.width / 2 - CARD_DEFAULT.w / 2, y: size.height / 2 }));
  };

  const fit = () => {
    const camera = fitting(items, size);
    if (camera !== null) cameraStore.set(camera);
  };

  const selectedCards = (): Card[] => [...selected].map((id) => byId.get(id)).filter((i): i is Card => i?.kind === 'card');

  keys.current = {
    boardSelect: toolKey('select'),
    boardHand: toolKey('hand'),
    boardTask: toolKey('task'),
    boardText: toolKey('text'),
    boardPen: toolKey('pen'),
    boardEraser: toolKey('eraser'),
    boardRectangle: toolKey('rectangle'),
    boardDiamond: toolKey('diamond'),
    boardEllipse: toolKey('ellipse'),
    boardArrow: toolKey('arrow'),
    boardLine: toolKey('line'),
    boardFit: fit,
    boardFind: find,
    boardSelectAll: () => setSelected(new Set(items.map((i) => i.id))),
    boardRemove: removeSelection,
    boardOpen: () => {
      if (placing !== null) return putDown(placing.pointer);
      const [card] = selectedCards();
      if (card !== undefined) open(card.taskId);
    },
    boardComplete: () => {
      const views = selectedCards().flatMap((c) => model.byId.get(c.taskId) ?? []);
      // A mix of done and not done all ends up done; only an all-done selection reopens.
      const reopen = views.length > 0 && views.every((v) => v.status.kind === 'done');
      for (const v of views) {
        if (reopen) actions.reopenTask.mutate({ id: v.task.id });
        else if (!isSettled(v.status.kind)) actions.completeTask.mutate({ id: v.task.id });
      }
    },
    boardEscape: () => {
      if (placing !== null) setPlacing(null);
      else if (confirmingSelection || confirmingRemove !== null) {
        setConfirmingSelection(false);
        setConfirmingRemove(null);
      } else if (tool !== 'select') setTool('select');
      else setSelected(new Set());
    },
  };

  /** Pastes copied items so they sit around the pointer, or just off where they were when the pointer is elsewhere. */
  const paste = ({ items: copied }: Clipboard) => {
    const usable = copied.filter((i) => i.kind !== 'card' || model.byId.has(i.taskId));
    if (usable.length === 0) return;
    const boxes = usable.map(itemBounds);
    const left = Math.min(...boxes.map((b) => b.x));
    const top = Math.min(...boxes.map((b) => b.y));
    const right = Math.max(...boxes.map((b) => b.x + b.w));
    const bottom = Math.max(...boxes.map((b) => b.y + b.h));
    const pointer = lastPointer.current === null ? null : world(lastPointer.current);
    const by = pointer === null ? { x: 24, y: 24 } : { x: pointer.x - (left + right) / 2, y: pointer.y - (top + bottom) / 2 };
    const pasted = usable.map((i) => {
      const at = { x: round(i.x + by.x), y: round(i.y + by.y) };
      if (i.kind === 'card') return { kind: 'card', taskId: i.taskId, w: i.w, h: i.h, ...at } as const;
      const { z: _z, ...rest } = i;
      return { ...rest, ...at, id: newId() };
    });
    const drawn = pasted.flatMap((i) => (i.kind === 'card' ? [] : [i]));
    patchBoard((all) => [...all, ...drawn.map((i, n) => ({ ...i, z: topZ(all) + n }))]);
    actions.pasteBoardItems.mutate({ items: pasted }, { onSuccess: (items) => setSelected(new Set(items.map((i) => i.id))) });
  };

  /** Text from elsewhere becomes text on the board, where the pointer is. */
  const pasteText = (text: string) => {
    const at = world(lastPointer.current ?? { x: size.width / 2, y: size.height / 2 });
    const item = { id: newId(), kind: 'text', x: round(at.x), y: round(at.y), text: text.slice(0, 5000), size: prefs.textSize, color: prefs.color } as const;
    patchBoard((all) => [...all, { ...item, z: topZ(all) }]);
    actions.addBoardItem.mutate(item);
    setSelected(new Set([item.id]));
  };

  // The board's own copy and paste, through the system clipboard. Fields and the task panel keep theirs.
  const clipboard = useRef<{ readonly plain: string; readonly data: Clipboard } | null>(null);
  const latest = useRef({ selected, items, model, removeItems, paste, pasteText });
  latest.current = { selected, items, model, removeItems, paste, pasteText };
  useEffect(() => {
    const ownsKeys = () => {
      const active = document.activeElement;
      return !(active instanceof HTMLElement && active.closest('input, textarea, select, [contenteditable="true"], .board-panel') !== null);
    };
    const copy = (e: ClipboardEvent, cut: boolean) => {
      const { selected, items, model, removeItems } = latest.current;
      if (!ownsKeys() || selected.size === 0 || e.clipboardData === null) return;
      const data: Clipboard = { items: items.filter((i) => selected.has(i.id)) };
      const plain = plainText(data.items, model);
      e.clipboardData.setData('text/plain', plain);
      e.clipboardData.setData(CLIPBOARD_TYPE, JSON.stringify(data));
      clipboard.current = { plain, data };
      e.preventDefault();
      // Cutting takes things off without asking: pasting brings the same tasks back.
      if (cut) removeItems([...selected]);
    };
    const onCopy = (e: ClipboardEvent) => copy(e, false);
    const onCut = (e: ClipboardEvent) => copy(e, true);
    const onPaste = (e: ClipboardEvent) => {
      if (!ownsKeys() || e.clipboardData === null) return;
      const raw = e.clipboardData.getData(CLIPBOARD_TYPE);
      const plain = e.clipboardData.getData('text/plain');
      // Some browsers drop custom types; the plain text then tells whether it is still what this board copied.
      const parsed = raw === '' ? null : clipboardSchema.safeParse(JSON.parse(raw));
      const data = parsed?.success === true ? parsed.data : clipboard.current?.plain === plain ? clipboard.current.data : null;
      e.preventDefault();
      if (data !== null) latest.current.paste(data);
      else if (plain.trim() !== '') latest.current.pasteText(plain.trim());
    };
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCut);
    document.addEventListener('paste', onPaste);
    return () => {
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCut);
      document.removeEventListener('paste', onPaste);
    };
  }, []);

  // Space held down moves the board around, whatever the tool.
  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable="true"]') !== null;
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !typing(e) && !e.repeat) {
        e.preventDefault();
        setSpaceHeld(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceHeld(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // Scrolling moves the board; pinching on a trackpad, or Ctrl/⌘ + scroll, zooms where the pointer is.
  useEffect(() => {
    const el = viewport.current;
    if (el === null) return;
    const onWheel = (e: WheelEvent) => {
      if (e.target instanceof Element && e.target.closest('textarea') !== null) return;
      e.preventDefault();
      const current = cameraStore.get();
      const unit = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey) {
        cameraStore.set(zoomAt(current, size, local(e), Math.exp(-e.deltaY * unit * 0.01)));
      } else {
        cameraStore.set({ ...current, cx: current.cx + (e.deltaX * unit) / current.zoom, cy: current.cy + (e.deltaY * unit) / current.zoom });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [size]);

  const twoFingers = (): { distance: number; mid: Point } | null => {
    const [a, b] = [...pointers.current.values()];
    if (a === undefined || b === undefined) return null;
    return { distance: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  /** Drops whatever a first finger started when a second one lands: two fingers move and zoom the board. */
  const cancelGesture = () => {
    gesture.current = null;
    setMoving(null);
    setResizing(null);
    setMarquee(null);
    setLiveStroke(null);
    setErasing(new Set());
  };

  const eraseAt = (client: { clientX: number; clientY: number }, hits: Set<BoardItemId>) => {
    for (const el of document.elementsFromPoint(client.clientX, client.clientY)) {
      const id = itemAt(el);
      const item = id === null ? undefined : byId.get(id);
      if (item !== undefined && item.kind !== 'card') hits.add(item.id);
    }
    setErasing(new Set(hits));
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    if (target.closest('button, a, input, textarea, .board-card-confirm') !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
    const screen = local(e);
    pointers.current.set(e.pointerId, screen);
    e.currentTarget.setPointerCapture(e.pointerId);
    setConfirmingRemove(null);
    setConfirmingSelection(false);

    const two = twoFingers();
    if (two !== null) {
      cancelGesture();
      gesture.current = { kind: 'pinch' };
      pinchStart.current = { ...two, camera: cameraStore.get() };
      return;
    }

    if (placing !== null && e.button === 0) {
      putDown(screen);
      e.preventDefault();
      return;
    }
    const at = world(screen);
    const current = cameraStore.get();
    if (e.button === 1 || tool === 'hand' || spaceHeld) {
      gesture.current = { kind: 'pan', from: screen, camera: current };
      return;
    }
    if (isShapeTool(tool)) {
      gesture.current = { kind: 'shape', shape: tool, from: at };
      setLiveShape({ shape: tool, x: at.x, y: at.y, w: 0, h: 0 });
      return;
    }
    switch (tool) {
      case 'pen':
        gesture.current = { kind: 'draw', points: [at.x, at.y] };
        setLiveStroke([at.x, at.y]);
        return;
      case 'eraser': {
        const hits = new Set<BoardItemId>();
        gesture.current = { kind: 'erase', hits };
        eraseAt(e, hits);
        return;
      }
      case 'text':
        setTextDraft({ id: null, at, text: '', size: prefs.textSize, color: prefs.color });
        setTool('select');
        e.preventDefault();
        return;
      case 'task':
        startNewTask({ x: at.x, y: at.y });
        setTool('select');
        e.preventDefault();
        return;
      case 'select':
        break;
    }

    const resizeId = target instanceof HTMLElement ? target.dataset['resize'] : undefined;
    const resized = resizeId === undefined ? undefined : byId.get(resizeId as BoardItemId);
    if (resized?.kind === 'card' || resized?.kind === 'shape') {
      gesture.current = { kind: 'resize', from: screen, item: resized };
      return;
    }
    const hit = itemAt(target);
    if (hit !== null) {
      const additive = e.shiftKey || e.metaKey || e.ctrlKey;
      const ids = selected.has(hit) ? selected : additive ? new Set([...selected, hit]) : new Set([hit]);
      setSelected(ids);
      gesture.current = { kind: 'move', from: screen, ids, clicked: hit, additive };
      return;
    }
    // A finger on empty board moves it around; a mouse draws a selection box.
    if (e.pointerType === 'touch') {
      setSelected(new Set());
      gesture.current = { kind: 'pan', from: screen, camera: current };
      return;
    }
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    if (!additive) setSelected(new Set());
    gesture.current = { kind: 'marquee', from: screen, additive };
    setMarquee({ from: screen, to: screen });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const screen = local(e);
    lastPointer.current = screen;
    if (placing !== null && e.pointerType !== 'touch') setPlacing({ ...placing, pointer: screen });
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, screen);
    const g = gesture.current;
    if (g === null) return;
    const zoom = cameraStore.get().zoom;
    switch (g.kind) {
      case 'pinch': {
        const two = twoFingers();
        const start = pinchStart.current;
        if (two === null || start === null) return;
        const scaled = zoomAt(start.camera, size, start.mid, two.distance / Math.max(start.distance, 1));
        cameraStore.set({ ...scaled, cx: scaled.cx - (two.mid.x - start.mid.x) / scaled.zoom, cy: scaled.cy - (two.mid.y - start.mid.y) / scaled.zoom });
        return;
      }
      case 'pan':
        cameraStore.set({ ...cameraStore.get(), cx: g.camera.cx - (screen.x - g.from.x) / zoom, cy: g.camera.cy - (screen.y - g.from.y) / zoom });
        return;
      case 'move':
        if (moving === null && Math.hypot(screen.x - g.from.x, screen.y - g.from.y) < 3) return;
        setMoving({ ids: g.ids, by: { x: (screen.x - g.from.x) / zoom, y: (screen.y - g.from.y) / zoom } });
        return;
      case 'marquee':
        setMarquee({ from: g.from, to: screen });
        return;
      case 'draw': {
        const at = world(screen);
        const lastX = g.points.at(-2) as number;
        const lastY = g.points.at(-1) as number;
        if (Math.hypot(at.x - lastX, at.y - lastY) * zoom < 2) return;
        g.points.push(at.x, at.y);
        setLiveStroke([...g.points]);
        return;
      }
      case 'erase':
        eraseAt(e, g.hits);
        return;
      case 'resize': {
        const [w, h] = [g.item.w + (screen.x - g.from.x) / zoom, g.item.h + (screen.y - g.from.y) / zoom];
        setResizing(
          g.item.kind === 'card'
            ? { id: g.item.id, w: Math.min(1200, Math.max(120, w)), h: Math.min(1200, Math.max(56, h)) }
            : isBoxed(g.item.shape)
              ? { id: g.item.id, w: Math.max(4, w), h: Math.max(4, h) }
              : { id: g.item.id, w, h },
        );
        return;
      }
      case 'shape':
        setLiveShape(shapeBetween(g.shape, g.from, world(screen), e.shiftKey));
        return;
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (g?.kind === 'pinch') {
      // Lifting one of two fingers ends the pinch; the other finger does nothing until it lifts too.
      if (pointers.current.size === 0) gesture.current = null;
      return;
    }
    gesture.current = null;
    if (g === null) return;
    switch (g.kind) {
      case 'pan':
        return;
      case 'move': {
        setMoving(null);
        if (moving === null) {
          // A plain click on one of several selected things picks just that one.
          if (!g.additive && g.ids.size > 1) setSelected(new Set([g.clicked]));
          else if (g.additive && selected.has(g.clicked) && g.ids === selected) setSelected(new Set([...selected].filter((id) => id !== g.clicked)));
          return;
        }
        const moves = [...g.ids].flatMap((id) => {
          const item = byId.get(id);
          return item === undefined ? [] : [{ id, x: round(item.x + moving.by.x), y: round(item.y + moving.by.y) }];
        });
        const to = new Map(moves.map((m) => [m.id, m]));
        patchBoard((all) => all.map((i) => (to.has(i.id) ? { ...i, ...to.get(i.id) } : i)));
        if (moves.length > 0) actions.moveBoardItems.mutate({ moves });
        return;
      }
      case 'marquee': {
        setMarquee(null);
        const box = marquee;
        if (box === null) return;
        const rect = viewport.current?.getBoundingClientRect();
        const ox = rect?.left ?? 0;
        const oy = rect?.top ?? 0;
        const [l, r] = [Math.min(box.from.x, box.to.x) + ox, Math.max(box.from.x, box.to.x) + ox];
        const [t, b] = [Math.min(box.from.y, box.to.y) + oy, Math.max(box.from.y, box.to.y) + oy];
        if (r - l < 3 && b - t < 3) return;
        const inside = [...(viewport.current?.querySelectorAll<Element>('[data-hit]') ?? [])].flatMap((el) => {
          const box = el.getBoundingClientRect();
          const id = itemAt(el);
          return id !== null && box.left < r && box.right > l && box.top < b && box.bottom > t ? [id] : [];
        });
        setSelected((s) => new Set([...(g.additive ? s : []), ...inside]));
        return;
      }
      case 'draw': {
        setLiveStroke(null);
        const [x0, y0] = g.points as [number, number];
        const points = g.points.map((n, i) => round(n - (i % 2 === 0 ? x0 : y0)));
        const item = { id: newId(), kind: 'stroke', x: round(x0), y: round(y0), points, color: prefs.color, width: prefs.penWidth } as const;
        patchBoard((all) => [...all, { ...item, z: topZ(all) }]);
        actions.addBoardItem.mutate(item);
        return;
      }
      case 'erase':
        setErasing(new Set());
        removeItems([...g.hits]);
        return;
      case 'resize': {
        setResizing(null);
        if (resizing === null) return;
        const [w, h] = [round(resizing.w), round(resizing.h)];
        patchBoard((all) => all.map((i) => (i.id === g.item.id && (i.kind === 'card' || i.kind === 'shape') ? { ...i, w, h } : i)));
        actions.resizeBoardItem.mutate({ id: g.item.id, w, h });
        return;
      }
      case 'shape': {
        setLiveShape(null);
        setTool('select');
        const drawn = liveShape ?? { shape: g.shape, x: g.from.x, y: g.from.y, w: 0, h: 0 };
        const tiny = Math.hypot(drawn.w, drawn.h) * cameraStore.get().zoom < 6;
        if (tiny && !isBoxed(g.shape)) return;
        // A click without a drag makes a box of a usual size, centred where it was clicked.
        const shape = settled(tiny ? { shape: g.shape, x: g.from.x - 60, y: g.from.y - 40, w: 120, h: 80 } : drawn);
        const item = { id: newId(), kind: 'shape', ...shape, color: prefs.color, width: prefs.penWidth, filled: prefs.filled } as const;
        patchBoard((all) => [...all, { ...item, z: topZ(all) }]);
        actions.addBoardItem.mutate(item);
        setSelected(new Set([item.id]));
        return;
      }
    }
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // The board holds on to the pointer while it is pressed, so the double-click comes to the board itself.
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (target === null) return;
    if (target.closest('button, input, textarea, .board-card-confirm') !== null || tool !== 'select') return;
    const hit = itemAt(target);
    const item = hit === null ? undefined : byId.get(hit);
    if (item?.kind === 'card') return open(item.taskId);
    if (item?.kind === 'text') return setTextDraft({ id: item.id, at: { x: item.x, y: item.y }, text: item.text, size: item.size, color: item.color });
    if (item === undefined) {
      startNewTask(cardAround(world(local(e)), CARD_DEFAULT.w));
    }
  };

  const interaction: BoardInteraction = {
    selected,
    moving,
    resizing,
    editingText: textDraft?.id ?? null,
    confirmingRemove,
    onOpen: open,
    onRemove: (card, view) => (isSettled(view.status.kind) ? removeItems([card.id]) : setConfirmingRemove(card.id)),
    onConfirmRemove: (card) => removeItems([card.id]),
    onCancelRemove: () => setConfirmingRemove(null),
  };

  const editingView = editing === null ? undefined : model.byId.get(editing.id);
  const unfinishedSelected = confirmingSelection ? unfinishedIn(selected) : 0;
  const cursor = placing !== null ? 'copy' : spaceHeld || tool === 'hand' ? 'grab' : tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair';

  return (
    <div className="board-page">
      <div
        ref={viewport}
        className={`board-viewport tool-${tool}`}
        style={{ ...paperStyle(camera, size), cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => {
          lastPointer.current = null;
          if (placing !== null) setPlacing({ ...placing, pointer: null });
        }}
        onDoubleClick={onDoubleClick}
      >
        <BoardWorld model={model} camera={camera} size={size} interaction={interaction} lifted={placingView === undefined ? null : cardIdOf(placingView.task.id)}>
          {placingView !== undefined && placing !== null && <CardShadow view={placingView} model={model} at={placingAt(placingView, placing.pointer)} />}
          {liveShape !== null && (
            <div className="board-item" style={{ left: liveShape.x, top: liveShape.y, zIndex: 1e6 }}>
              <ShapeDrawing shape={{ id: 'drawing' as BoardItemId, ...liveShape, color: prefs.color, width: prefs.penWidth, filled: prefs.filled }} />
            </div>
          )}
          {liveStroke !== null && (
            <svg className={`board-stroke c-${prefs.color}`} width="1" height="1" aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, zIndex: 1e6 }}>
              <polyline className="stroke-line" points={liveStroke.join(' ')} strokeWidth={prefs.penWidth} />
            </svg>
          )}
          {textDraft !== null && <TextInput draft={textDraft} onChange={(text) => setTextDraft({ ...textDraft, text })} onDone={commitText} />}
          {newTaskAt !== null && (
            <NewTaskInput
              key={`${newTaskAt.x},${newTaskAt.y}`}
              at={newTaskAt}
              destination={prefs.destination}
              model={model}
              onAdded={setNewTaskAt}
              onClose={() => setNewTaskAt(null)}
            />
          )}
        </BoardWorld>
        {erasing.size > 0 && (
          <style>{[...erasing].map((id) => `[data-item-id="${CSS.escape(id)}"]{opacity:.25}`).join('')}</style>
        )}
        {marquee !== null && (
          <div
            className="board-marquee"
            style={{
              left: Math.min(marquee.from.x, marquee.to.x),
              top: Math.min(marquee.from.y, marquee.to.y),
              width: Math.abs(marquee.to.x - marquee.from.x),
              height: Math.abs(marquee.to.y - marquee.from.y),
            }}
          />
        )}
      </div>

      <div className="board-bar board-tools" role="toolbar" aria-label="Board tools">
        <button type="button" className="icon-button board-menu" aria-label="Open menu" onClick={onMenu}>
          <Menu size={16} />
        </button>
        {tools.map((t) => (
          <button
            key={t.tool}
            type="button"
            className="board-tool"
            aria-pressed={tool === t.tool}
            aria-label={t.label}
            title={`${t.label} (${hint(t.key)})`}
            onClick={() => toolKey(t.tool)()}
          >
            {t.icon}
          </button>
        ))}
        <button
          type="button"
          className="board-tool board-find-button"
          aria-pressed={finding || placing !== null}
          aria-label="Put an existing task on the board"
          title={`Put an existing task on the board (${hint('boardFind')})`}
          onClick={() => (finding ? setFinding(false) : find())}
        >
          <ListPlus size={16} />
        </button>
        {(tool === 'pen' || tool === 'text' || isShapeTool(tool) || textDraft !== null) && (
          <>
            <span className="board-bar-gap" />
            {inkColors.map((c) => (
              <button
                key={c}
                type="button"
                className={`board-swatch c-${c}`}
                aria-label={`Colour ${c}`}
                aria-pressed={prefs.color === c}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => {
                  setPrefs({ color: c });
                  if (textDraft !== null) setTextDraft({ ...textDraft, color: c });
                }}
              />
            ))}
            <span className="board-bar-gap" />
            {tool === 'pen' || isShapeTool(tool)
              ? [
                  ...PEN_WIDTHS.map((w) => (
                    <button key={w} type="button" className="board-tool" aria-label={`Line ${w}`} aria-pressed={prefs.penWidth === w} onClick={() => setPrefs({ penWidth: w })}>
                      <span className="board-width" style={{ height: w }} />
                    </button>
                  )),
                  ...(isShapeTool(tool) && isBoxed(tool)
                    ? [
                        <button
                          key="fill"
                          type="button"
                          className="board-tool"
                          aria-label="Fill"
                          title="Tint the inside"
                          aria-pressed={prefs.filled}
                          onClick={() => setPrefs({ filled: !prefs.filled })}
                        >
                          <PaintBucket size={15} />
                        </button>,
                      ]
                    : []),
                ]
              : textSizeSchema.options.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className="board-tool board-size"
                    aria-label={`Text size ${s.toUpperCase()}`}
                    aria-pressed={(textDraft?.size ?? prefs.textSize) === s}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setPrefs({ textSize: s });
                      if (textDraft !== null) setTextDraft({ ...textDraft, size: s });
                    }}
                  >
                    {s.toUpperCase()}
                  </button>
                ))}
          </>
        )}
      </div>

      <div className="board-bar board-top-right">
        {finishedCards.length > 0 && (
          <button
            type="button"
            className="board-chip"
            title="Take every done or archived task off the board. The tasks stay where they are."
            onClick={() => {
              const gone = new Set(finishedCards.map((c) => c.id));
              patchBoard((all) => all.filter((i) => !gone.has(i.id)));
              actions.removeFinishedFromBoard.mutate();
            }}
          >
            <Trash2 size={13} /> Remove all finished ({finishedCards.length})
          </button>
        )}
        <DestinationPicker prefs={prefs} model={model} onChange={(destination) => setPrefs({ destination })} />
      </div>

      <div className="board-bar board-zoom">
        <button type="button" className="board-tool" aria-label="Zoom out" onClick={() => cameraStore.set(zoomAt(camera, size, { x: size.width / 2, y: size.height / 2 }, 1 / 1.25))}>
          <Minus size={15} />
        </button>
        <button type="button" className="board-tool board-zoom-level num" title="Back to 100%" onClick={() => cameraStore.set({ ...camera, zoom: 1 })}>
          {Math.round(camera.zoom * 100)}%
        </button>
        <button type="button" className="board-tool" aria-label="Zoom in" onClick={() => cameraStore.set(zoomAt(camera, size, { x: size.width / 2, y: size.height / 2 }, 1.25))}>
          <Plus size={15} />
        </button>
        <button type="button" className="board-tool" aria-label="Show everything" title={`Show everything (${hint('boardFit')})`} onClick={fit}>
          <Scan size={15} />
        </button>
      </div>

      {items.length === 0 && newTaskAt === null && textDraft === null && (
        <div className="board-empty">
          <strong>An empty board</strong>
          <span>Double-click anywhere to add a task, or press <kbd>N</kbd>. While you drag a task in any list, this board shows up in the corner: drop it there.</span>
        </div>
      )}

      {finding && (
        <BoardFind
          model={model}
          onClose={() => setFinding(false)}
          onPick={(id) => {
            setFinding(false);
            setTool('select');
            setPlacing({ id, pointer: lastPointer.current });
          }}
        />
      )}

      {placingView !== undefined && (
        <div className="board-bar board-confirm" role="status">
          <span>
            Click where “{placingView.task.title}” goes. <kbd>↵</kbd> puts it down where it is, <kbd>Esc</kbd> cancels.
          </span>
          <button type="button" className="link-button" onClick={() => setPlacing(null)}>
            Cancel
          </button>
        </div>
      )}

      {confirmingSelection && (
        <div className="board-bar board-confirm" role="alertdialog" aria-label="Confirm removing from the board">
          <span>
            Take {selected.size === 1 ? 'it' : `these ${selected.size}`} off the board? {unfinishedSelected === 1 ? 'One task is' : `${unfinishedSelected} tasks are`} not finished. The tasks stay.
          </span>
          <button type="button" className="danger-button" autoFocus onClick={() => removeItems([...selected])}>
            Remove
          </button>
          <button type="button" className="link-button" onClick={() => setConfirmingSelection(false)}>
            Keep
          </button>
        </div>
      )}

      {editingView !== undefined && editing !== null && (
        <aside className="board-panel" aria-label="Task">
          <ul className="rows">
            <TaskEditor
              key={editing.id}
              view={editingView}
              model={model}
              focus={editing.focus}
              onClose={() => setEditing(null)}
              onLeave={() => setEditing((current) => (current?.id === editing.id ? null : current))}
              onDoneThen={(view) =>
                onDoneThen(view, (added) => {
                  const card = byId.get(cardIdOf(view.task.id));
                  if (card !== undefined && card.kind === 'card') actions.placeTask.mutate({ taskId: added, x: card.x, y: card.y + card.h + 24 });
                  nonce.current += 1;
                  setEditing({ id: added, focus: { intent: 'title', nonce: nonce.current } });
                })
              }
              onOpenTask={onOpenTask}
            />
          </ul>
        </aside>
      )}
    </div>
  );
};
