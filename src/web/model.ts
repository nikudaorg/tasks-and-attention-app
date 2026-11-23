import { useEffect, useState } from 'react';
import { inView, taskViewNames, type List, type ListId, type TaskId, type TaskViewName } from '../domain/index.ts';
import type { TaskView } from '../service/index.ts';

export type Route =
  | { readonly kind: 'view'; readonly view: TaskViewName }
  | { readonly kind: 'list'; readonly id: ListId }
  | { readonly kind: 'history' };

const parseRoute = (hash: string): Route => {
  const [, first, second] = hash.split('/');
  if (first === 'history') return { kind: 'history' };
  if (first === 'list' && second !== undefined && second !== '') return { kind: 'list', id: second as ListId };
  const view = taskViewNames.find((v) => v === first);
  return { kind: 'view', view: view ?? 'next' };
};

export const routeHref = (route: Route): string => {
  switch (route.kind) {
    case 'view':
      return `#/${route.view}`;
    case 'list':
      return `#/list/${route.id}`;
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
};

export const buildModel = (views: readonly TaskView[], lists: readonly List[]): Model => ({
  views,
  byId: new Map(views.map((v) => [v.task.id, v])),
  lists: [...lists].sort((a, b) => a.name.localeCompare(b.name)),
  listsById: new Map(lists.map((l) => [l.id, l])),
});

export const inViewOf = (view: TaskViewName) => (v: TaskView): boolean => inView(view, v.task, v.status);

export const reviewDue = (v: TaskView): boolean => v.status.kind === 'waiting' && v.status.reviewDue;

/** Starred first, then oldest first: the order Nirvana uses for action lists. */
export const byFocusThenAge = (a: TaskView, b: TaskView): number =>
  Number(b.task.focused) - Number(a.task.focused) || a.task.createdAt.localeCompare(b.task.createdAt);

export const byNextReview = (a: TaskView, b: TaskView): number => {
  const at = (v: TaskView) => (v.task.state.kind === 'waiting' ? v.task.state.nextReviewAt : '');
  return at(a).localeCompare(at(b));
};

export const byCompletedDesc = (a: TaskView, b: TaskView): number => {
  const at = (v: TaskView) => (v.task.state.kind === 'done' ? v.task.state.completedAt : '');
  return at(b).localeCompare(at(a));
};
