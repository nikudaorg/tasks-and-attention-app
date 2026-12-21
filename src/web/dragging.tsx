import {
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDndContext,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type Modifier,
} from '@dnd-kit/core';
import { useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { cardIdOf, type ListId, type TaskId } from '../domain/index.ts';
import type { TaskView } from '../service/index.ts';
import { placeOnBoard, useActions, useToast } from './actions.tsx';
import { BoardWorld, CardShadow, cardSize, paperStyle } from './BoardCanvas.tsx';
import { cameraStore, cardAround, scaledTo, toWorld, useCamera, useSize, type Point } from './boardView.ts';
import type { Model } from './model.ts';

/** What a drop place does: puts the task in this list. `null`: takes it out of its list. */
type DropData = { readonly listId: ListId | null };

const TRAY = 'tray';

const isInside = (el: HTMLElement | null, p: Point): boolean => {
  if (el === null) return false;
  const r = el.getBoundingClientRect();
  return p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;
};

/**
 * The tray floats above the page, so it wins over whatever lies under it. The board, once it has grown,
 * floats above both: nothing under it is a drop place then.
 */
const underPointer = (board: RefObject<HTMLElement | null>): CollisionDetection => (args) => {
  if (args.pointerCoordinates !== null && isInside(board.current, args.pointerCoordinates)) return [];
  const hits = pointerWithin(args);
  const inTray = hits.filter((h) => String(h.id).startsWith(`${TRAY}:`));
  return inTray.length > 0 ? inTray : hits;
};

/** Where the pointer is now, from where the drag started and how far it went. */
const pointerOf = (activator: Event | null, delta: Point): Point | null => {
  if (activator === null) return null;
  const start = 'touches' in activator ? (activator as TouchEvent).touches[0] : (activator as MouseEvent);
  return start === undefined ? null : { x: start.clientX + delta.x, y: start.clientY + delta.y };
};

/** Rows are wide, so the dragged card follows the pointer instead of keeping the row's position. */
const besidePointer: Modifier = ({ activatorEvent, activeNodeRect, transform }) => {
  if (activatorEvent === null || activeNodeRect === null) return transform;
  const point = 'touches' in activatorEvent ? (activatorEvent as TouchEvent).touches[0] : (activatorEvent as MouseEvent);
  if (point === undefined) return transform;
  return { ...transform, x: transform.x + point.clientX - activeNodeRect.left + 12, y: transform.y + point.clientY - activeNodeRect.top + 8 };
};

const useDraggedTask = (model: Model): TaskView | undefined => {
  const { active } = useDndContext();
  return active === null ? undefined : model.byId.get(active.id as TaskId);
};

/** Makes a task draggable. Done tasks stay where they are. */
export const useTaskDrag = (view: TaskView) => {
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: view.task.id,
    data: { listId: view.task.listId } satisfies DropData,
    disabled: view.status.kind === 'done',
  });
  return { ref: setNodeRef, listeners, isDragging };
};

/** Makes an element a place to drop tasks into a list. `place` tells apart several drop places for the same list. */
export const useListDrop = (place: string, listId: ListId | null) => {
  const { setNodeRef, isOver, active } = useDroppable({ id: `${place}:${listId ?? 'none'}`, data: { listId } satisfies DropData });
  const from = active?.data.current as DropData | undefined;
  return { ref: setNodeRef, isTarget: isOver && from !== undefined && from.listId !== listId };
};

const TrayItem = ({ listId, current, children }: { listId: ListId | null; current: boolean; children: ReactNode }) => {
  const drop = useListDrop(TRAY, listId);
  return (
    <span ref={drop.ref} className={`tray-item${drop.isTarget ? ' is-target' : ''}${current ? ' is-current' : ''}`}>
      {children}
    </span>
  );
};

/** Shown while dragging: every list, including ones with no tasks on this page. */
const DropTray = ({ model }: { model: Model }) => {
  const dragged = useDraggedTask(model);
  if (dragged === undefined) return null;
  return (
    <div className="drop-tray" aria-hidden="true">
      <TrayItem listId={null} current={dragged.task.listId === null}>No list</TrayItem>
      {model.lists.map((list) => (
        <TrayItem key={list.id} listId={list.id} current={dragged.task.listId === list.id}>
          <span className={`list-dot c-${list.color}`} /> {list.name}
        </TrayItem>
      ))}
    </div>
  );
};

/**
 * The board, small in the corner while a task is dragged. Over it, it grows to nearly the whole screen,
 * so the task can be dropped in just the right place; leaving it shrinks it back.
 */
const BoardDrop = ({ model, pointer, zone }: { model: Model; pointer: Point | null; zone: RefObject<HTMLDivElement | null> }) => {
  const dragged = useDraggedTask(model);
  return dragged === undefined ? null : <BoardDropView model={model} dragged={dragged} pointer={pointer} zone={zone} />;
};

const screen = () => ({ width: window.innerWidth, height: window.innerHeight });

/**
 * Where on the board a card of width `w` lands when let go with the pointer at `client` over the board in the
 * corner. Its shadow is drawn there too, so it lands exactly where it was seen.
 */
const landing = (zone: HTMLElement, client: Point, w: number): Point => {
  const rect = zone.getBoundingClientRect();
  const size = { width: zone.clientWidth, height: zone.clientHeight };
  const camera = scaledTo(cameraStore.get(), screen(), size);
  return cardAround(toWorld(camera, size, { x: client.x - rect.left - zone.clientLeft, y: client.y - rect.top - zone.clientTop }), w);
};

const BoardDropView = ({
  model,
  dragged,
  pointer,
  zone,
}: {
  model: Model;
  dragged: TaskView;
  /** Where the pointer is while it is over the board; `null` while it is elsewhere and the board is small. */
  pointer: Point | null;
  zone: RefObject<HTMLDivElement | null>;
}) => {
  const camera = useCamera();
  const size = useSize(zone);
  const view = scaledTo(camera, screen(), size);
  const id = cardIdOf(dragged.task.id);
  const onBoard = model.board.some((i) => i.id === id);
  const grown = pointer !== null;
  const at = pointer === null || zone.current === null ? null : landing(zone.current, pointer, cardSize(model, dragged).w);
  return (
    <div ref={zone} className={`board-drop${grown ? ' is-grown' : ''}`} style={paperStyle(view, size)} aria-hidden="true" inert>
      <BoardWorld model={model} camera={view} size={size} interaction={null} lifted={at === null ? null : id}>
        {at !== null && <CardShadow view={dragged} model={model} at={at} />}
      </BoardWorld>
      <span className="board-drop-label">{grown ? (onBoard ? 'Drop to move it here' : 'Drop to put it on the board') : 'Board'}</span>
    </div>
  );
};

/** Over the board the task is drawn as its card, where it will land, instead of following the pointer as a label. */
const DraggedTask = ({ model, overBoard }: { model: Model; overBoard: boolean }) => {
  const dragged = useDraggedTask(model);
  return dragged === undefined || overBoard ? null : <div className="drag-card">{dragged.task.title}</div>;
};

/** Lets tasks be dragged between lists. Touch drags start with a long press, so scrolling still works. */
export const ListDragging = ({ model, children }: { model: Model; children: ReactNode }) => {
  const actions = useActions();
  const toast = useToast();
  const board = useRef<HTMLDivElement>(null);
  /** The pointer, while it is over the board in the corner. */
  const [overBoard, setOverBoard] = useState<Point | null>(null);
  const pointer = useRef<Point | null>(null);
  const collisions = useMemo(() => underPointer(board), []);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisions}
      onDragMove={({ activatorEvent, delta }) => {
        pointer.current = pointerOf(activatorEvent, delta);
        const at = pointer.current;
        setOverBoard(at !== null && isInside(board.current, at) ? at : null);
      }}
      onDragCancel={() => setOverBoard(null)}
      onDragEnd={({ active, over }) => {
        setOverBoard(null);
        const at = pointer.current;
        const zone = board.current;
        if (overBoard !== null && at !== null && zone !== null) {
          const view = model.byId.get(active.id as TaskId);
          if (view === undefined) return;
          placeOnBoard(actions, view.task.id, landing(zone, at, cardSize(model, view).w));
          toast('info', `Put “${view.task.title}” on the board.`);
          return;
        }
        if (over === null) return;
        const from = active.data.current as DropData;
        const { listId } = over.data.current as DropData;
        if (from.listId !== listId) actions.updateTask.mutate({ id: active.id as TaskId, listId });
      }}
    >
      {children}
      <DropTray model={model} />
      <BoardDrop model={model} pointer={overBoard} zone={board} />
      <DragOverlay dropAnimation={null} modifiers={[besidePointer]}>
        <DraggedTask model={model} overBoard={overBoard !== null} />
      </DragOverlay>
    </DndContext>
  );
};
