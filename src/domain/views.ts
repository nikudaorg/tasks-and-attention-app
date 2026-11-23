import { z } from 'zod';
import type { TaskStatus } from './logic.ts';
import type { Task, Timestamp } from './schema.ts';

export const taskViewNames = ['focus', 'next', 'waiting', 'blocked', 'done'] as const;
export const taskViewNameSchema = z.enum(taskViewNames);
export type TaskViewName = z.infer<typeof taskViewNameSchema>;

/**
 * The moment a view is computed for. `horizon` is where Focus stops looking ahead
 * for scheduled tasks: the end of the viewer's day in the UI, 24 hours ahead for agents.
 */
export type ViewClock = { readonly now: Timestamp; readonly horizon: Timestamp };

/**
 * Which built-in view a task appears in. Focus holds what needs attention now:
 * unfinished tasks scheduled before the horizon (including ones whose time has passed), waiting
 * tasks due for review, and starred tasks.
 */
export const inView = (view: TaskViewName, task: Task, status: TaskStatus, clock: ViewClock): boolean => {
  switch (view) {
    case 'focus':
      if (status.kind === 'done') return false;
      return (
        task.focused ||
        (status.kind === 'waiting' && status.reviewDue) ||
        (task.schedule !== null && task.schedule.start < clock.horizon)
      );
    case 'next':
    case 'waiting':
    case 'blocked':
    case 'done':
      return status.kind === view;
  }
};
