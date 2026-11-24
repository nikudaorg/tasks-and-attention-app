import { z } from 'zod';
import {
  listColorSchema,
  listIdSchema,
  listSchema,
  notesSchema,
  reviewEveryDaysSchema,
  scheduleMinutesSchema,
  taskIdSchema,
  timestampSchema,
  titleSchema,
  waitingForSchema,
} from '../domain/index.ts';

/** A moment as callers send it: any ISO time with an offset, stored as UTC. */
const instantInput = z.iso
  .datetime({ offset: true })
  .transform((iso) => new Date(iso).toISOString())
  .pipe(timestampSchema);

const scheduleInput = z
  .object({
    start: instantInput.describe('When the task starts, ISO 8601 with an offset, e.g. "2026-11-24T15:00:00+04:00".'),
    minutes: scheduleMinutesSchema.describe('How long the slot lasts, in minutes (5 to 1440).'),
  })
  .describe('A time slot the task is planned for.');

const maybeFields = {
  remindAt: instantInput
    .nullable()
    .describe('When to offer this task in Next again, ISO 8601 with an offset. `null` for no reminder.'),
};

const waitingFields = {
  waitingFor: waitingForSchema.describe('Who or what the task is waiting on, e.g. "Reply from Anna".'),
  reviewEveryDays: reviewEveryDaysSchema.describe('How often to revisit this waiting task, in days.'),
};

export const createTaskInput = z
  .object({
    title: titleSchema,
    notes: notesSchema.optional().describe('Free-form notes. Omit for none.'),
    listId: listIdSchema.optional().describe('Functional list to put the task in. Omit for no list.'),
    blockedBy: z.array(taskIdSchema).optional().describe('Ids of tasks that must be completed first.'),
    focused: z.boolean().optional().describe('Star the task so it shows in Focus.'),
    waiting: z.object(waitingFields).optional().describe('Create the task already waiting on something.'),
    maybe: z.object(maybeFields).optional().describe('Create the task in Maybe: undecided, but kept in sight.'),
    schedule: scheduleInput.optional().describe('Plan the task for a time slot. Omit for unscheduled.'),
  })
  .refine(
    (t) => t.maybe === undefined || (t.waiting === undefined && t.schedule === undefined && t.focused !== true),
    'A maybe task cannot also be waiting, scheduled or starred.',
  );
export type CreateTaskInput = z.infer<typeof createTaskInput>;

export const updateTaskInput = z.object({
  id: taskIdSchema,
  title: titleSchema.optional(),
  notes: notesSchema.optional(),
  listId: listIdSchema.nullable().optional().describe('`null` removes the task from its list.'),
  blockedBy: z.array(taskIdSchema).optional().describe('Replaces the full set of blockers.'),
  focused: z.boolean().optional(),
  schedule: scheduleInput.nullable().optional().describe('A new time slot; `null` unschedules the task.'),
});
export type UpdateTaskInput = z.infer<typeof updateTaskInput>;

export const taskIdInput = z.object({ id: taskIdSchema });

export const setWaitingInput = z.object({ id: taskIdSchema, ...waitingFields });
export type SetWaitingInput = z.infer<typeof setWaitingInput>;

export const setMaybeInput = z.object({ id: taskIdSchema, ...maybeFields });
export type SetMaybeInput = z.infer<typeof setMaybeInput>;

export const addNextStepInput = z.object({
  afterId: taskIdSchema.describe('The new task will be blocked by this task.'),
  title: titleSchema,
});

export const completeThenAddInput = z.object({
  id: taskIdSchema,
  title: titleSchema.describe('Title of the task that comes next.'),
});

export const createListInput = z.object({ name: listSchema.shape.name, color: listColorSchema });

export const updateListInput = z.object({
  id: listIdSchema,
  name: listSchema.shape.name.optional(),
  color: listColorSchema.optional(),
});

export const listIdInput = z.object({ id: listIdSchema });

export const restoreInput = z.object({
  toChangeId: z.number().int().nonnegative().describe('Restore to the state right after this change. 0 restores to empty.'),
});

export const changePageInput = z.object({
  /** Return changes older than this id. Absent: start from the newest change. */
  cursor: z.number().int().positive().nullish(),
  limit: z.number().int().min(1).max(200),
});
