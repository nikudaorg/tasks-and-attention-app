import { z } from 'zod';
import { daySchema, intervalSchema, momentSchema, timestampSchema } from './time.ts';

export const taskIdSchema = z.string().min(1).brand<'TaskId'>();
export type TaskId = z.infer<typeof taskIdSchema>;

export const listIdSchema = z.string().min(1).brand<'ListId'>();
export type ListId = z.infer<typeof listIdSchema>;

export const listColors = ['blue', 'green', 'amber', 'red', 'violet', 'teal', 'pink', 'slate'] as const;
export const listColorSchema = z.enum(listColors);
export type ListColor = z.infer<typeof listColorSchema>;

export const TITLE_MAX = 500;
export const titleSchema = z.string().trim().min(1).max(TITLE_MAX);
export const notesSchema = z.string().max(20_000);

/** Waiting tasks used to be stored with whom they wait for, and an interval in whole days. */
const formerWaitingSchema = z
  .object({ kind: z.literal('waiting'), reviewEveryDays: z.number(), nextReviewAt: timestampSchema })
  .transform((s) => ({ kind: s.kind, remindAt: s.nextReviewAt, again: { count: s.reviewEveryDays, unit: 'd' as const } }));

const currentTaskStateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('open') }),
  /** Will be done, but not now. */
  z.object({ kind: z.literal('later') }),
  /** Asks about itself at `remindAt`, and then `again` after each time it is still waiting. */
  z.object({ kind: z.literal('waiting'), remindAt: momentSchema, again: intervalSchema }),
  /** Not sure it will ever be done, but kept in sight. `remindAt: null`: no reminder. */
  z.object({ kind: z.literal('maybe'), remindAt: momentSchema.nullable() }),
  z.object({ kind: z.literal('done'), completedAt: timestampSchema }),
  /** Decided against for good. */
  z.object({ kind: z.literal('archived'), archivedAt: timestampSchema }),
]);

export const taskStateSchema = z.union([formerWaitingSchema, currentTaskStateSchema]);
export type TaskState = z.infer<typeof taskStateSchema>;

export const scheduleMinutesSchema = z.number().int().min(5).max(24 * 60);

/** What the task is planned for: a time slot, or a whole day. */
export const scheduleSchema = z.union([
  z.object({ start: timestampSchema, minutes: scheduleMinutesSchema }),
  z.object({ start: daySchema }),
]);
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

export const boardItemIdSchema = z.string().min(1).max(100).brand<'BoardItemId'>();
export type BoardItemId = z.infer<typeof boardItemIdSchema>;

/** A place on the board. The board has no edges, but numbers this far out mean something went wrong. */
const coordinateSchema = z.number().min(-10_000_000).max(10_000_000);

/** `ink` is the board's plain foreground; the rest are the list colours. */
export const inkColors = ['ink', ...listColors] as const;
export const inkColorSchema = z.enum(inkColors);
export type InkColor = z.infer<typeof inkColorSchema>;

export const textSizes = ['s', 'm', 'l'] as const;

export const shapeKinds = ['rectangle', 'diamond', 'ellipse', 'arrow', 'line'] as const;
export type ShapeKind = (typeof shapeKinds)[number];

export const CARD_DEFAULT = { w: 240, h: 112 } as const;
export const cardWidthSchema = z.number().min(120).max(1200);
export const cardHeightSchema = z.number().min(56).max(1200);

/** Every item sits at (`x`, `y`), its top left corner, and is drawn above items with a lower `z`. */
const placed = { id: boardItemIdSchema, x: coordinateSchema, y: coordinateSchema, z: z.number().int() };

export const boardItemSchema = z.discriminatedUnion('kind', [
  /** A task, drawn as a rectangle. A task has at most one card. */
  z.object({ ...placed, kind: z.literal('card'), taskId: taskIdSchema, w: cardWidthSchema, h: cardHeightSchema }),
  z.object({ ...placed, kind: z.literal('text'), text: z.string().trim().min(1).max(5000), size: z.enum(textSizes), color: inkColorSchema }),
  /** A pen line. `points` are x, y pairs relative to (`x`, `y`). */
  z.object({
    ...placed,
    kind: z.literal('stroke'),
    points: z
      .array(coordinateSchema)
      .min(2)
      .max(20_000)
      .refine((p) => p.length % 2 === 0, 'Points come in x, y pairs.'),
    color: inkColorSchema,
    width: z.number().min(1).max(40),
  }),
  /**
   * A drawn shape from (`x`, `y`) to (`x` + `w`, `y` + `h`). Lines and arrows keep their direction, so `w` and `h`
   * can be negative; the other shapes are stored from their top left corner. `filled`: tinted inside.
   */
  z.object({
    ...placed,
    kind: z.literal('shape'),
    shape: z.enum(shapeKinds),
    w: coordinateSchema,
    h: coordinateSchema,
    color: inkColorSchema,
    width: z.number().min(1).max(40),
    filled: z.boolean(),
  }),
]);
export type BoardItem = Readonly<z.infer<typeof boardItemSchema>>;
export type Card = Extract<BoardItem, { kind: 'card' }>;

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
  z.object({ entity: z.literal('boardItem'), id: boardItemIdSchema, before: boardItemSchema.nullable(), after: boardItemSchema.nullable() }),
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
  readonly boardItems: ReadonlyMap<BoardItemId, BoardItem>;
};
