import type { BoardItem, BoardItemId, Change, EntityDiff, List, ListId, Schedule, Snapshot, Task, TaskId } from './schema.ts';
import { endOfDay, instantOf, toTimestamp, type TimeZone, type Timestamp } from './time.ts';

export type ScheduleState = 'upcoming' | 'now' | 'today' | 'over';

export const scheduleStart = (schedule: Schedule, zone: TimeZone): Timestamp => instantOf(schedule.start, zone);

export const scheduleEnd = (schedule: Schedule, zone: TimeZone): Timestamp =>
  'minutes' in schedule
    ? toTimestamp(new Date(Date.parse(schedule.start) + schedule.minutes * 60_000))
    : endOfDay(schedule.start, zone);

/** Where `now` falls: before the plan starts, inside its slot (`now`) or its day (`today`), or after it. */
export const scheduleState = (schedule: Schedule, now: Timestamp, zone: TimeZone): ScheduleState => {
  if (now < scheduleStart(schedule, zone)) return 'upcoming';
  if (now >= scheduleEnd(schedule, zone)) return 'over';
  return 'minutes' in schedule ? 'now' : 'today';
};

const DAY_MS = 86_400_000;

/** Whether the plan starts more than 24 hours from `now`, too far off to act on. */
export const isFarOff = (schedule: Schedule, now: Timestamp, zone: TimeZone): boolean =>
  Date.parse(scheduleStart(schedule, zone)) > Date.parse(now) + DAY_MS;

export type TaskStatus =
  | { readonly kind: 'next' }
  | { readonly kind: 'later' }
  | { readonly kind: 'scheduled' }
  | { readonly kind: 'blocked'; readonly by: readonly TaskId[] }
  | { readonly kind: 'waiting'; readonly reviewDue: boolean }
  | { readonly kind: 'maybe'; readonly reminderDue: boolean }
  | { readonly kind: 'done' }
  | { readonly kind: 'archived' };

/** Whether the task is something to get done: not finished, not undecided, not given up. */
export const isActive = (status: TaskStatus): boolean =>
  status.kind === 'next' || status.kind === 'later' || status.kind === 'scheduled' || status.kind === 'blocked' || status.kind === 'waiting';

/** Whether nothing more will happen to the task. Settled tasks do not block others. */
export const isSettled = (kind: TaskStatus['kind'] | Task['state']['kind']): boolean => kind === 'done' || kind === 'archived';

/** Where a task stands right now. Blocked (by unsettled blockers) and scheduled (planned for a far-off time) are derived, never stored. */
export const deriveStatus = (task: Task, tasks: Snapshot['tasks'], now: Timestamp, zone: TimeZone): TaskStatus => {
  switch (task.state.kind) {
    case 'done':
    case 'archived':
    case 'later':
      return { kind: task.state.kind };
    case 'maybe':
      return { kind: 'maybe', reminderDue: task.state.remindAt !== null && instantOf(task.state.remindAt, zone) <= now };
    case 'waiting':
      return { kind: 'waiting', reviewDue: instantOf(task.state.remindAt, zone) <= now };
    case 'open': {
      const by = task.blockedBy.filter((id) => {
        const blocker = tasks.get(id);
        return blocker === undefined || !isSettled(blocker.state.kind);
      });
      if (by.length > 0) return { kind: 'blocked', by };
      return { kind: task.schedule !== null && isFarOff(task.schedule, now, zone) ? 'scheduled' : 'next' };
    }
  }
};

/** Ids of tasks that list `id` among their blockers. */
export const dependentsOf = (id: TaskId, tasks: Snapshot['tasks']): readonly TaskId[] =>
  [...tasks.values()].filter((t) => t.blockedBy.includes(id)).map((t) => t.id);

/**
 * Whether making `taskId` blocked by `blockerId` would create a cycle,
 * i.e. `blockerId` already (transitively) waits on `taskId`.
 */
export const wouldCycle = (taskId: TaskId, blockerId: TaskId, tasks: Snapshot['tasks']): boolean => {
  const seen = new Set<TaskId>();
  const stack: TaskId[] = [blockerId];
  while (stack.length > 0) {
    const current = stack.pop() as TaskId;
    if (current === taskId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    stack.push(...(tasks.get(current)?.blockedBy ?? []));
  }
  return false;
};

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const diffMaps = <K extends string, V>(
  before: ReadonlyMap<K, V>,
  after: ReadonlyMap<K, V>,
  make: (id: K, before: V | null, after: V | null) => EntityDiff,
): EntityDiff[] => {
  const ids = new Set<K>([...before.keys(), ...after.keys()]);
  return [...ids].flatMap((id) => {
    const b = before.get(id) ?? null;
    const a = after.get(id) ?? null;
    return sameJson(b, a) ? [] : [make(id, b, a)];
  });
};

export const diffSnapshots = (before: Snapshot, after: Snapshot): EntityDiff[] => [
  ...diffMaps<ListId, List>(before.lists, after.lists, (id, b, a) => ({ entity: 'list', id, before: b, after: a })),
  ...diffMaps<TaskId, Task>(before.tasks, after.tasks, (id, b, a) => ({ entity: 'task', id, before: b, after: a })),
  ...diffMaps<BoardItemId, BoardItem>(before.boardItems, after.boardItems, (id, b, a) => ({ entity: 'boardItem', id, before: b, after: a })),
];

const setOrDelete = <K, V>(map: Map<K, V>, id: K, value: V | null): void => {
  if (value === null) map.delete(id);
  else map.set(id, value);
};

/** The snapshot as it was before `laterChanges` happened. `laterChanges` must be every change after the target point. */
export const rewind = (current: Snapshot, laterChanges: readonly Change[]): Snapshot => {
  const tasks = new Map(current.tasks);
  const lists = new Map(current.lists);
  const boardItems = new Map(current.boardItems);
  const newestFirst = [...laterChanges].sort((a, b) => b.id - a.id);
  for (const change of newestFirst) {
    for (const diff of [...change.diffs].reverse()) {
      switch (diff.entity) {
        case 'task':
          setOrDelete(tasks, diff.id, diff.before);
          break;
        case 'list':
          setOrDelete(lists, diff.id, diff.before);
          break;
        case 'boardItem':
          setOrDelete(boardItems, diff.id, diff.before);
          break;
      }
    }
  }
  return { tasks, lists, boardItems };
};

/** A task has at most one card, so the card's id is made from the task's. */
export const cardIdOf = (taskId: TaskId): BoardItemId => `card:${taskId}` as BoardItemId;
