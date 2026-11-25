import { z } from 'zod';
import { isActive, scheduleStart, type TaskStatus } from './logic.ts';
import type { Task } from './schema.ts';
import type { TimeZone, Timestamp } from './time.ts';

export const taskViewNames = ['focus', 'next', 'later', 'waiting', 'blocked', 'scheduled', 'maybe', 'done', 'archive'] as const;
export const taskViewNameSchema = z.enum(taskViewNames);
export type TaskViewName = z.infer<typeof taskViewNameSchema>;

/**
 * The moment a view is computed for. `horizon` is where Focus stops looking ahead
 * for scheduled tasks: the end of the viewer's day in the UI, 24 hours ahead for agents.
 */
export type ViewClock = { readonly now: Timestamp; readonly horizon: Timestamp; readonly zone: TimeZone };

/**
 * Which built-in view a task appears in. Focus holds what needs attention now:
 * active tasks scheduled before the horizon (including ones whose time has passed), waiting
 * tasks due for review, and starred tasks. A maybe task whose reminder is due moves from Maybe to Next.
 */
export const inView = (view: TaskViewName, task: Task, status: TaskStatus, clock: ViewClock): boolean => {
  switch (view) {
    case 'focus':
      if (!isActive(status)) return false;
      return (
        task.focused ||
        (status.kind === 'waiting' && status.reviewDue) ||
        (task.schedule !== null && scheduleStart(task.schedule, clock.zone) < clock.horizon)
      );
    default:
      return homeView(status) === view;
  }
};

/** The one view, besides Focus, that a task belongs to. */
export const homeView = (status: TaskStatus): Exclude<TaskViewName, 'focus'> => {
  switch (status.kind) {
    case 'maybe':
      return status.reminderDue ? 'next' : 'maybe';
    case 'archived':
      return 'archive';
    default:
      return status.kind;
  }
};
