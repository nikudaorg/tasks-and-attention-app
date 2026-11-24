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
import type { ReactNode } from 'react';
import type { ListId, TaskId } from '../domain/index.ts';
import type { TaskView } from '../service/index.ts';
import { useActions } from './actions.tsx';
import type { Model } from './model.ts';

/** What a drop place does: puts the task in this list. `null`: takes it out of its list. */
type DropData = { readonly listId: ListId | null };

const TRAY = 'tray';

/** The tray floats above the page, so it wins over whatever lies under it. */
const underPointer: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const inTray = hits.filter((h) => String(h.id).startsWith(`${TRAY}:`));
  return inTray.length > 0 ? inTray : hits;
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

const DraggedTask = ({ model }: { model: Model }) => {
  const dragged = useDraggedTask(model);
  return dragged === undefined ? null : <div className="drag-card">{dragged.task.title}</div>;
};

/** Lets tasks be dragged between lists. Touch drags start with a long press, so scrolling still works. */
export const ListDragging = ({ model, children }: { model: Model; children: ReactNode }) => {
  const actions = useActions();
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={underPointer}
      onDragEnd={({ active, over }) => {
        if (over === null) return;
        const from = active.data.current as DropData;
        const { listId } = over.data.current as DropData;
        if (from.listId !== listId) actions.updateTask.mutate({ id: active.id as TaskId, listId });
      }}
    >
      {children}
      <DropTray model={model} />
      <DragOverlay dropAnimation={null} modifiers={[besidePointer]}>
        <DraggedTask model={model} />
      </DragOverlay>
    </DndContext>
  );
};
