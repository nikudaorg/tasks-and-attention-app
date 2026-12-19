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
import { CARD_DEFAULT, cardIdOf, type ListId, type TaskId } from '../domain/index.ts';
import type { TaskView } from '../service/index.ts';
import { patchBoard, useActions, useToast } from './actions.tsx';
import { BoardWorld, paperStyle } from './BoardCanvas.tsx';
import { cameraStore, scaledTo, toWorld, useCamera, useSize, type Point } from './boardView.ts';

const cameraNow = cameraStore.get;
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
const BoardDrop = ({ model, grown, zone }: { model: Model; grown: boolean; zone: RefObject<HTMLDivElement | null> }) => {
  const dragged = useDraggedTask(model);
  return dragged === undefined ? null : <BoardDropView model={model} dragged={dragged} grown={grown} zone={zone} />;
};

const BoardDropView = ({ model, dragged, grown, zone }: { model: Model; dragged: TaskView; grown: boolean; zone: RefObject<HTMLDivElement | null> }) => {
  const camera = useCamera();
  const size = useSize(zone);
  const view = scaledTo(camera, { width: window.innerWidth, height: window.innerHeight }, size);
  const onBoard = model.board.some((i) => i.id === cardIdOf(dragged.task.id));
  return (
    <div ref={zone} className={`board-drop${grown ? ' is-grown' : ''}`} style={paperStyle(view, size)} aria-hidden="true" inert>
      <BoardWorld model={model} camera={view} size={size} interaction={null} />
      <span className="board-drop-label">{grown ? (onBoard ? 'Drop to move it here' : 'Drop to put it on the board') : 'Board'}</span>
    </div>
  );
};

const DraggedTask = ({ model }: { model: Model }) => {
  const dragged = useDraggedTask(model);
  return dragged === undefined ? null : <div className="drag-card">{dragged.task.title}</div>;
};

/** Lets tasks be dragged between lists. Touch drags start with a long press, so scrolling still works. */
export const ListDragging = ({ model, children }: { model: Model; children: ReactNode }) => {
  const actions = useActions();
  const toast = useToast();
  const board = useRef<HTMLDivElement>(null);
  const [overBoard, setOverBoard] = useState(false);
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
        const inside = pointer.current !== null && isInside(board.current, pointer.current);
        if (inside !== overBoard) setOverBoard(inside);
      }}
      onDragCancel={() => setOverBoard(false)}
      onDragEnd={({ active, over }) => {
        setOverBoard(false);
        const at = pointer.current;
        const zone = board.current?.getBoundingClientRect();
        if (overBoard && at !== null && zone !== undefined) {
          const view = model.byId.get(active.id as TaskId);
          if (view === undefined) return;
          // The dragged card hangs just right of the pointer, so that is where it lands.
          const size = { width: zone.width, height: zone.height };
          const p = toWorld(scaledTo(cameraNow(), { width: window.innerWidth, height: window.innerHeight }, size), size, {
            x: at.x - zone.left + 12,
            y: at.y - zone.top + 8,
          });
          const place = { taskId: view.task.id, x: Math.round(p.x), y: Math.round(p.y) };
          const id = cardIdOf(view.task.id);
          patchBoard((all) => {
            const z = Math.max(0, ...all.map((i) => i.z)) + 1;
            const existing = all.find((i) => i.id === id);
            return existing === undefined
              ? [...all, { id, kind: 'card', taskId: view.task.id, x: place.x, y: place.y, z, ...CARD_DEFAULT }]
              : all.map((i) => (i.id === id ? { ...i, x: place.x, y: place.y, z } : i));
          });
          actions.placeTask.mutate(place);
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
      <BoardDrop model={model} grown={overBoard} zone={board} />
      <DragOverlay dropAnimation={null} modifiers={[besidePointer]}>
        <DraggedTask model={model} />
      </DragOverlay>
    </DndContext>
  );
};
