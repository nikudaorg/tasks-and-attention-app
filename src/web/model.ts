import { useEffect, useState } from 'react';
import {
  inView,
  instantOf,
  scheduleStart,
  scheduleState,
  taskViewNames,
  type BoardItem,
  type List,
  type ListId,
  type ScheduleState,
  type TaskId,
  type TaskViewName,
  type Timestamp,
  type ViewClock,
} from '../domain/index.ts';
import type { TaskView } from '../service/index.ts';
import { localZone } from './zone.ts';

export type Route =
  | { readonly kind: 'view'; readonly view: TaskViewName }
  | { readonly kind: 'list'; readonly id: ListId }
  | { readonly kind: 'board' }
  | { readonly kind: 'history' };

const parseRoute = (hash: string): Route => {
  const [, first, second] = hash.split('/');
  if (first === 'history') return { kind: 'history' };
  if (first === 'board') return { kind: 'board' };
  if (first === 'list' && second !== undefined && second !== '') return { kind: 'list', id: second as ListId };
  const view = taskViewNames.find((v) => v === first);
  return { kind: 'view', view: view ?? 'focus' };
};

export const routeHref = (route: Route): string => {
  switch (route.kind) {
    case 'view':
      return `#/${route.view}`;
    case 'list':
      return `#/list/${route.id}`;
    case 'board':
      return '#/board';
    case 'history':
      return '#/history';
  }
};

export const useRoute = (): Route => {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
};

export type Model = {
  readonly views: readonly TaskView[];
  readonly byId: ReadonlyMap<TaskId, TaskView>;
  readonly lists: readonly List[];
  readonly listsById: ReadonlyMap<ListId, List>;
  readonly board: readonly BoardItem[];
};

export const buildModel = (views: readonly TaskView[], lists: readonly List[], board: readonly BoardItem[]): Model => ({
  views,
  board: [...board].sort((a, b) => a.z - b.z),
  byId: new Map(views.map((v) => [v.task.id, v])),
  lists: [...lists].sort((a, b) => a.name.localeCompare(b.name)),
  listsById: new Map(lists.map((l) => [l.id, l])),
});

export const inViewOf = (view: TaskViewName, clock: ViewClock) => (v: TaskView): boolean =>
  inView(view, v.task, v.status, clock);

/** Where the task's plan stands right now; `null` when it is not scheduled. */
export const slotState = (v: TaskView, now: Timestamp): ScheduleState | null =>
  v.task.schedule === null ? null : scheduleState(v.task.schedule, now, localZone);

export const byScheduleStart = (a: TaskView, b: TaskView): number => {
  const at = (v: TaskView) => (v.task.schedule === null ? '' : scheduleStart(v.task.schedule, localZone));
  return at(a).localeCompare(at(b));
};

/** A waiting task whose reminder has come: it asks whether it is still waiting. */
export const reviewDue = (v: TaskView): boolean => v.status.kind === 'waiting' && v.status.reviewDue;

/** Starred first, then oldest first: the order Nirvana uses for action lists. */
export const byFocusThenAge = (a: TaskView, b: TaskView): number =>
  Number(b.task.focused) - Number(a.task.focused) || a.task.createdAt.localeCompare(b.task.createdAt);

export const byCompletedDesc = (a: TaskView, b: TaskView): number => {
  const at = (v: TaskView) => (v.task.state.kind === 'done' ? v.task.state.completedAt : '');
  return at(b).localeCompare(at(a));
};

/** A maybe task whose reminder has come: Next offers it. */
export const reminderDue = (v: TaskView): boolean => v.status.kind === 'maybe' && v.status.reminderDue;

/** Soonest reminder first, then tasks without one. */
export const byReminder = (a: TaskView, b: TaskView): number => {
  const at = ({ task: { state } }: TaskView) =>
    (state.kind === 'maybe' || state.kind === 'waiting') && state.remindAt !== null ? instantOf(state.remindAt, localZone) : '9999';
  return at(a).localeCompare(at(b)) || a.task.createdAt.localeCompare(b.task.createdAt);
};

export const byArchivedDesc = (a: TaskView, b: TaskView): number => {
  const at = (v: TaskView) => (v.task.state.kind === 'archived' ? v.task.state.archivedAt : '');
  return at(b).localeCompare(at(a));
};

export type Grouped = {
  readonly loose: readonly TaskView[];
  readonly groups: readonly { readonly list: List; readonly tasks: readonly TaskView[] }[];
};

/** Splits tasks into those in no list and one group per list, lists in sidebar order. Keeps the order within each. */
export const groupByList = (tasks: readonly TaskView[], model: Model): Grouped => ({
  loose: tasks.filter((v) => v.task.listId === null || !model.listsById.has(v.task.listId)),
  groups: model.lists
    .map((list) => ({ list, tasks: tasks.filter((v) => v.task.listId === list.id) }))
    .filter((g) => g.tasks.length > 0),
});

const DAY_MS = 86_400_000;

/** Finished in the last 24 hours: Next keeps showing it, crossed out. */
export const doneWithinDay = (v: TaskView, now: Timestamp): boolean =>
  v.task.state.kind === 'done' && Date.parse(v.task.state.completedAt) > Date.parse(now) - DAY_MS;
