import { z } from 'zod';

export const taskIdSchema = z.string().min(1).brand<'TaskId'>();
export type TaskId = z.infer<typeof taskIdSchema>;

export const listIdSchema = z.string().min(1).brand<'ListId'>();
export type ListId = z.infer<typeof listIdSchema>;

export const timestampSchema = z.iso.datetime().brand<'Timestamp'>();
export type Timestamp = z.infer<typeof timestampSchema>;

export const toTimestamp = (date: Date): Timestamp => date.toISOString() as Timestamp;

export const listColors = ['blue', 'green', 'amber', 'red', 'violet', 'teal', 'pink', 'slate'] as const;
export const listColorSchema = z.enum(listColors);
export type ListColor = z.infer<typeof listColorSchema>;

export const TITLE_MAX = 500;
export const titleSchema = z.string().trim().min(1).max(TITLE_MAX);
export const notesSchema = z.string().max(20_000);
export const reviewEveryDaysSchema = z.number().int().min(1).max(365);
export const waitingForSchema = z.string().trim().min(1).max(500);

export const taskStateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('open') }),
  z.object({
    kind: z.literal('waiting'),
    waitingFor: waitingForSchema,
    reviewEveryDays: reviewEveryDaysSchema,
    nextReviewAt: timestampSchema,
  }),
  /** Not sure it will ever be done, but kept in sight. `remindAt: null`: no reminder. */
  z.object({ kind: z.literal('maybe'), remindAt: timestampSchema.nullable() }),
  z.object({ kind: z.literal('done'), completedAt: timestampSchema }),
  /** Decided against for good. */
  z.object({ kind: z.literal('archived'), archivedAt: timestampSchema }),
]);
export type TaskState = z.infer<typeof taskStateSchema>;

export const scheduleMinutesSchema = z.number().int().min(5).max(24 * 60);

/** A time slot the task is planned for. */
export const scheduleSchema = z.object({
  start: timestampSchema,
  minutes: scheduleMinutesSchema,
});
export type Schedule = Readonly<z.infer<typeof scheduleSchema>>;

export const taskSchema = z.object({
  id: taskIdSchema,
  title: titleSchema,
  notes: notesSchema,
  state: taskStateSchema,
  /** `null`: the task is not in any functional list. */
  listId: listIdSchema.nullable(),
  /** Tasks that must be done before this one can be done. */
  blockedBy: z.array(taskIdSchema).readonly(),
  focused: z.boolean(),
  /**
   * `null`: not scheduled. Tasks stored before scheduling existed have no field;
   * they read as unscheduled.
   */
  schedule: scheduleSchema.nullable().default(null),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Task = Readonly<z.infer<typeof taskSchema>>;

export const listSchema = z.object({
  id: listIdSchema,
  name: z.string().trim().min(1).max(100),
  color: listColorSchema,
});
export type List = Readonly<z.infer<typeof listSchema>>;

export const changeSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ui') }),
  /** `agentName: null`: the agent did not identify itself. */
  z.object({ kind: z.literal('agent'), agentName: z.string().nullable() }),
  z.object({ kind: z.literal('restore'), toChangeId: z.number().int().nonnegative() }),
  /** An undo is a restore that walks back one step each time it is repeated. */
  z.object({ kind: z.literal('undo'), toChangeId: z.number().int().nonnegative() }),
]);
export type ChangeSource = z.infer<typeof changeSourceSchema>;

/** `before: null`: entity was created. `after: null`: entity was deleted. */
export const entityDiffSchema = z.discriminatedUnion('entity', [
  z.object({ entity: z.literal('task'), id: taskIdSchema, before: taskSchema.nullable(), after: taskSchema.nullable() }),
  z.object({ entity: z.literal('list'), id: listIdSchema, before: listSchema.nullable(), after: listSchema.nullable() }),
]);
export type EntityDiff = z.infer<typeof entityDiffSchema>;

export const changeSchema = z.object({
  id: z.number().int().positive(),
  at: timestampSchema,
  source: changeSourceSchema,
  summary: z.string(),
  diffs: z.array(entityDiffSchema),
});
export type Change = z.infer<typeof changeSchema>;

export type Snapshot = {
  readonly tasks: ReadonlyMap<TaskId, Task>;
  readonly lists: ReadonlyMap<ListId, List>;
};
