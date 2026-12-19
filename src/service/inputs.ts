import { z } from 'zod';
import {
  boardItemIdSchema,
  boardItemSchema,
  DEFAULT_AGAIN,
  daySchema,
  intervalSchema,
  listColorSchema,
  listIdSchema,
  listSchema,
  notesSchema,
  parseInterval,
  scheduleMinutesSchema,
  taskIdSchema,
  timestampSchema,
  titleSchema,
} from '../domain/index.ts';

/** A moment as callers send it: any ISO time with an offset, stored as UTC. */
const instantInput = z.iso
  .datetime({ offset: true })
  .transform((iso) => new Date(iso).toISOString())
  .pipe(timestampSchema);

const momentInput = z.union([daySchema, instantInput]);
const MOMENT_FORMS = 'A day ("2026-11-28", which means 8:00 that day for the owner) or an exact time, ISO 8601 with an offset.';

const intervalText = z.string().transform((text, ctx) => {
  const interval = parseInterval(text);
  if (interval !== null) return interval;
  ctx.addIssue({ code: 'custom', message: 'Not a length of time. Use e.g. "30min", "2h", "1d", "2w" or "1m" (months).' });
  return z.NEVER;
});
/** Text, or an interval as it is stored (MCP parses its input before the operation does). */
const intervalInput = z.union([intervalText, intervalSchema]);

const scheduleInput = z
  .union([
    z.object({
      start: instantInput.describe('When the task starts, ISO 8601 with an offset, e.g. "2026-11-24T15:00:00+04:00".'),
      minutes: scheduleMinutesSchema.describe('How long the slot lasts, in minutes (5 to 1440).'),
    }),
    z.strictObject({ start: daySchema.describe('A whole day, e.g. "2026-11-28". It has no length.') }),
  ])
  .describe('What the task is planned for: a time slot, or a whole day.');

const maybeFields = {
  remindAt: momentInput.nullable().describe(`When to offer this task in Next again. ${MOMENT_FORMS} \`null\` for no reminder.`),
};

const waitingFields = {
  remindAt: momentInput.describe(`When to first ask whether it is still waiting. ${MOMENT_FORMS}`),
  again: intervalInput
    .default(DEFAULT_AGAIN)
    .describe('How long until it asks again, each time it is still waiting: "30min", "2h", "1d", "2w" or "1m" (months).'),
};

export const createTaskInput = z
  .object({
    title: titleSchema,
    notes: notesSchema.optional().describe('Free-form notes. Omit for none.'),
    listId: listIdSchema.optional().describe('Functional list to put the task in. Omit for no list.'),
    blockedBy: z.array(taskIdSchema).optional().describe('Ids of tasks that must be completed first.'),
    focused: z.boolean().optional().describe('Star the task so it shows in Focus.'),
    later: z.boolean().optional().describe('Create the task in Later: to be done, but not now.'),
    waiting: z.object(waitingFields).optional().describe('Create the task already waiting on something outside.'),
    maybe: z.object(maybeFields).optional().describe('Create the task in Maybe: undecided, but kept in sight.'),
    schedule: scheduleInput.optional().describe('Plan the task for a time slot or a day. Omit for unscheduled.'),
  })
  .refine(
    (t) => t.maybe === undefined || (t.waiting === undefined && t.schedule === undefined && t.focused !== true),
    'A maybe task cannot also be waiting, scheduled or starred.',
  )
  .refine(
    (t) => t.later !== true || (t.waiting === undefined && t.maybe === undefined && t.schedule === undefined && t.focused !== true),
    'A later task cannot also be waiting, maybe, scheduled or starred.',
  );
export type CreateTaskInput = z.infer<typeof createTaskInput>;

export const updateTaskInput = z.object({
  id: taskIdSchema,
  title: titleSchema.optional(),
  notes: notesSchema.optional(),
  listId: listIdSchema.nullable().optional().describe('`null` removes the task from its list.'),
  blockedBy: z.array(taskIdSchema).optional().describe('Replaces the full set of blockers.'),
  focused: z.boolean().optional(),
  schedule: scheduleInput.nullable().optional().describe('A new time slot or day; `null` unschedules the task.'),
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

const [, textItem, strokeItem, shapeItem] = boardItemSchema.options;
const point = { x: textItem.shape.x, y: textItem.shape.y };

export const placeTaskInput = z.object({
  taskId: taskIdSchema,
  ...point,
});

export const createBoardTaskInput = z.object({
  task: createTaskInput,
  ...point,
});

/** Text and drawings get their id from whoever makes them, so they can be shown before the server answers. */
export const addBoardItemInput = z.discriminatedUnion('kind', [textItem.omit({ z: true }), strokeItem.omit({ z: true }), shapeItem.omit({ z: true })]);

const [cardItem] = boardItemSchema.options;

/**
 * What was copied, at the places to paste it. A card brings its task back if the task has no card now,
 * and otherwise makes a copy of the task.
 */
export const pasteBoardItemsInput = z.object({
  items: z
    .array(
      z.discriminatedUnion('kind', [cardItem.omit({ id: true, z: true }), textItem.omit({ z: true }), strokeItem.omit({ z: true }), shapeItem.omit({ z: true })]),
    )
    .min(1)
    .max(5000),
});

export const moveBoardItemsInput = z.object({
  moves: z.array(z.object({ id: boardItemIdSchema, ...point })).min(1).max(5000),
});

/** A card's or a shape's new size. Each kind keeps its own limits; a line's size is where it ends. */
export const resizeBoardItemInput = z.object({ id: boardItemIdSchema, w: shapeItem.shape.w, h: shapeItem.shape.h });

export const editBoardTextInput = z.object({
  id: boardItemIdSchema,
  text: textItem.shape.text,
  size: textItem.shape.size,
  color: textItem.shape.color,
});

export const boardItemIdsInput = z.object({ ids: z.array(boardItemIdSchema).min(1).max(5000) });
