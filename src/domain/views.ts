import { z } from 'zod';
import type { TaskStatus } from './logic.ts';
import type { Task } from './schema.ts';

export const taskViewNames = ['focus', 'next', 'waiting', 'blocked', 'done'] as const;
export const taskViewNameSchema = z.enum(taskViewNames);
export type TaskViewName = z.infer<typeof taskViewNameSchema>;

/**
 * Which built-in view a task appears in. Focus holds starred unfinished tasks
 * plus waiting tasks that are due for review, so nothing waiting is forgotten.
 */
export const inView = (view: TaskViewName, task: Task, status: TaskStatus): boolean => {
  switch (view) {
    case 'focus':
      return (task.focused && status.kind !== 'done') || (status.kind === 'waiting' && status.reviewDue);
    case 'next':
    case 'waiting':
    case 'blocked':
    case 'done':
      return status.kind === view;
  }
};
