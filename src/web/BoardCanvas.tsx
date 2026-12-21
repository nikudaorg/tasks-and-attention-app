import { Maximize2, Star, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { CARD_DEFAULT, cardIdOf, homeView, isSettled, type BoardItem, type BoardItemId, type Card } from '../domain/index.ts';

type Shape = Extract<BoardItem, { kind: 'shape' }>;
import type { TaskView } from '../service/index.ts';
import { strokePath, TEXT_PX, type Camera, type Point, type Size } from './boardView.ts';
import type { Model } from './model.ts';
import { CheckButton, SchedulePill } from './TaskRow.tsx';
import { viewMeta } from './TaskPage.tsx';

/** What the board page adds on top of the drawing: what is selected, and what is being moved right now. */
export type BoardInteraction = {
  readonly selected: ReadonlySet<BoardItemId>;
  /** Items being dragged, and how far so far. Saved only when the drag ends. */
  readonly moving: { readonly ids: ReadonlySet<BoardItemId>; readonly by: Point } | null;
  /** A card being resized, at its new size so far. */
  readonly resizing: { readonly id: BoardItemId; readonly w: number; readonly h: number } | null;
  /** Text being edited in place is drawn by the page, not here. */
  readonly editingText: BoardItemId | null;
  /** The card that asks whether to take its unfinished task off the board. */
  readonly confirmingRemove: BoardItemId | null;
  readonly onOpen: (taskId: TaskView['task']['id']) => void;
  readonly onRemove: (card: Card, view: TaskView) => void;
  readonly onConfirmRemove: (card: Card) => void;
  readonly onCancelRemove: () => void;
};

/** A task's card: its title, where it stands, and the start of its notes. Finished tasks are crossed out. */
const TaskCard = ({
  card,
  view,
  model,
  size,
  interaction,
}: {
  card: Card;
  view: TaskView;
  model: Model;
  size: { readonly w: number; readonly h: number };
  interaction: BoardInteraction | null;
}) => {
  const { task, status } = view;
  const list = task.listId === null ? undefined : model.listsById.get(task.listId);
  const home = homeView(status);
  const finished = isSettled(status.kind);
  const confirming = interaction?.confirmingRemove === card.id;
  return (
    <div
      className={`board-card${finished ? ' is-finished' : ''}${list === undefined ? '' : ` c-${list.color} in-list`}`}
      style={{ width: size.w, minHeight: size.h }}
    >
      <div className="board-card-head">
        {interaction === null ? <span className={`check${status.kind === 'done' ? ' checked' : ''}`} /> : <CheckButton view={view} />}
        <span className="board-card-title">{task.title}</span>
      </div>
      <div className="board-card-meta">
        {task.focused && <Star size={12} className="board-star" fill="currentColor" aria-label="Starred" />}
        {list !== undefined && (
          <span className="board-list">
            <span className="list-dot" /> {list.name}
          </span>
        )}
        {home !== 'next' && home !== 'done' && (
          <span className="board-status">
            {viewMeta[home].icon} {viewMeta[home].title}
          </span>
        )}
        <SchedulePill view={view} />
      </div>
      {task.notes.trim() !== '' && <p className="board-card-notes">{task.notes}</p>}
      {interaction !== null &&
        (confirming ? (
          <div className="board-card-confirm" onPointerDown={(e) => e.stopPropagation()}>
            <span>Take it off the board? The task stays.</span>
            <button type="button" className="danger-button" autoFocus onClick={() => interaction.onConfirmRemove(card)}>
              Remove
            </button>
            <button type="button" className="link-button" onClick={interaction.onCancelRemove}>
              Keep
            </button>
          </div>
        ) : (
          <span className="board-card-actions">
            <button type="button" className="icon-button" aria-label={`Open “${task.title}”`} title="Open (double-click, or Enter)" onClick={() => interaction.onOpen(task.id)}>
              <Maximize2 size={13} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={`Take “${task.title}” off the board`}
              title={finished ? 'Take off the board' : 'Take off the board (asks first)'}
              onClick={() => interaction.onRemove(card, view)}
            >
              <X size={14} />
            </button>
          </span>
        ))}
    </div>
  );
};

/** The outline of a shape in its own coordinates, from (0, 0) to (`w`, `h`). */
export const shapePath = ({ shape, w, h, width }: Pick<Shape, 'shape' | 'w' | 'h' | 'width'>): string => {
  switch (shape) {
    case 'rectangle': {
      const r = Math.min(8, Math.abs(w) / 4, Math.abs(h) / 4);
      const [x0, y0, x1, y1] = [Math.min(0, w), Math.min(0, h), Math.max(0, w), Math.max(0, h)];
      return `M ${x0 + r} ${y0} H ${x1 - r} Q ${x1} ${y0} ${x1} ${y0 + r} V ${y1 - r} Q ${x1} ${y1} ${x1 - r} ${y1} H ${x0 + r} Q ${x0} ${y1} ${x0} ${y1 - r} V ${y0 + r} Q ${x0} ${y0} ${x0 + r} ${y0} Z`;
    }
    case 'diamond':
      return `M ${w / 2} 0 L ${w} ${h / 2} L ${w / 2} ${h} L 0 ${h / 2} Z`;
    case 'ellipse': {
      const [rx, ry] = [Math.abs(w) / 2, Math.abs(h) / 2];
      return `M 0 ${h / 2} A ${rx} ${ry} 0 1 0 ${w} ${h / 2} A ${rx} ${ry} 0 1 0 0 ${h / 2} Z`;
    }
    case 'line':
      return `M 0 0 L ${w} ${h}`;
    case 'arrow': {
      // The head grows with the line, up to a size that still reads as a head.
      const length = Math.hypot(w, h);
      const head = Math.min(18 + width * 2, length / 3);
      const angle = Math.atan2(h, w);
      const wing = (turn: number) => `${w - head * Math.cos(angle + turn)} ${h - head * Math.sin(angle + turn)}`;
      return `M 0 0 L ${w} ${h} M ${wing(0.5)} L ${w} ${h} L ${wing(-0.5)}`;
    }
  }
};

const isOpen = (shape: Shape['shape']): boolean => shape === 'line' || shape === 'arrow';

export const ShapeDrawing = ({ shape }: { shape: Pick<Shape, 'id' | 'shape' | 'w' | 'h' | 'width' | 'color' | 'filled'> }) => {
  const d = shapePath(shape);
  const filled = shape.filled && !isOpen(shape.shape);
  return (
    <svg className={`board-stroke c-${shape.color}`} width="1" height="1" aria-hidden="true">
      <path className={`shape-hit${filled ? ' is-filled' : ''}`} d={d} strokeWidth={shape.width + 14} data-hit={shape.id} />
      <path className={`stroke-line${filled ? ' is-filled' : ''}`} d={d} strokeWidth={shape.width} />
    </svg>
  );
};

const ItemContent = ({ item, model, interaction }: { item: BoardItem; model: Model; interaction: BoardInteraction | null }) => {
  switch (item.kind) {
    case 'card': {
      const view = model.byId.get(item.taskId);
      if (view === undefined) return null;
      const resized = interaction?.resizing?.id === item.id ? interaction.resizing : item;
      return <TaskCard card={item} view={view} model={model} size={resized} interaction={interaction} />;
    }
    case 'text':
      return (
        <div className={`board-text c-${item.color}`} style={{ fontSize: TEXT_PX[item.size] }}>
          {item.text}
        </div>
      );
    case 'shape': {
      const size = interaction?.resizing?.id === item.id ? interaction.resizing : item;
      return <ShapeDrawing shape={{ ...item, w: size.w, h: size.h }} />;
    }
    case 'stroke': {
      const d = strokePath(item.points);
      return (
        <svg className={`board-stroke c-${item.color}`} width="1" height="1" aria-hidden="true">
          <path className="stroke-hit" d={d} strokeWidth={item.width + 14} data-hit={item.id} />
          <path className="stroke-line" d={d} strokeWidth={item.width} />
        </svg>
      );
    }
  }
};

/**
 * The board's items, drawn as `camera` sees them on a viewport of `size`. Without `interaction` it is a still
 * picture, as in the board that shows up in the corner while a task is dragged.
 */
export const BoardWorld = ({
  model,
  camera,
  size,
  interaction,
  lifted = null,
  children,
}: {
  model: Model;
  camera: Camera;
  size: Size;
  interaction: BoardInteraction | null;
  /** A card being carried somewhere else: it stays faint where it is until it lands. */
  lifted?: BoardItemId | null;
  /** More to draw in board coordinates, above the items. */
  children?: ReactNode;
}) => (
  <div
    className="board-world"
    style={{
      transform: `translate(${size.width / 2 - camera.cx * camera.zoom}px, ${size.height / 2 - camera.cy * camera.zoom}px) scale(${camera.zoom})`,
    }}
  >
    {model.board.map((item) => {
      if (interaction?.editingText === item.id) return null;
      const by = interaction?.moving?.ids.has(item.id) === true ? interaction.moving.by : { x: 0, y: 0 };
      const selected = interaction?.selected.has(item.id) === true;
      return (
        <div
          key={item.id}
          className={`board-item is-${item.kind}${selected ? ' is-selected' : ''}${item.id === lifted ? ' is-lifted' : ''}`}
          data-item-id={item.id}
          data-hit={item.kind === 'stroke' || item.kind === 'shape' ? undefined : item.id}
          style={{ left: item.x + by.x, top: item.y + by.y, zIndex: item.z }}
        >
          <ItemContent item={item} model={model} interaction={interaction} />
          {selected && interaction?.selected.size === 1 && (item.kind === 'card' || item.kind === 'shape') && (
            <ResizeHandle item={item} resizing={interaction.resizing} />
          )}
        </div>
      );
    })}
    {children}
  </div>
);

/** The size a task's card has on the board, or will have when it is put there. */
export const cardSize = (model: Model, view: TaskView): { readonly w: number; readonly h: number } => {
  const card = model.board.find((i) => i.id === cardIdOf(view.task.id));
  return card?.kind === 'card' ? card : CARD_DEFAULT;
};

/** A task held over the board, drawn where it will land when let go. */
export const CardShadow = ({ view, model, at }: { view: TaskView; model: Model; at: Point }) => {
  const size = cardSize(model, view);
  const card: Card = { id: cardIdOf(view.task.id), kind: 'card', taskId: view.task.id, x: at.x, y: at.y, z: 0, ...size };
  return (
    <div className="board-item is-card is-shadow" style={{ left: at.x, top: at.y, zIndex: 1e6 }} aria-hidden="true">
      <TaskCard card={card} view={view} model={model} size={size} interaction={null} />
    </div>
  );
};

/** Cards grow from their bottom right corner; a shape from its far corner, which for a line is where it ends. */
const ResizeHandle = ({ item, resizing }: { item: Card | Shape; resizing: BoardInteraction['resizing'] }) => {
  const size = resizing?.id === item.id ? resizing : item;
  return <span className="resize-handle" data-resize={item.id} style={item.kind === 'shape' ? { left: size.w - 6, top: size.h - 6 } : undefined} />;
};

/** The dotted paper under the board, moving and scaling with it. */
export const paperStyle = (camera: Camera, size: Size): React.CSSProperties => {
  const step = 24 * camera.zoom;
  return {
    backgroundSize: `${step}px ${step}px`,
    backgroundPosition: `${size.width / 2 - camera.cx * camera.zoom}px ${size.height / 2 - camera.cy * camera.zoom}px`,
  };
};
