import { z } from 'zod';
import { listIdSchema, type ListId, type Schedule } from '../domain/index.ts';
import type { createTaskInput } from '../service/index.ts';

/** Where a new task starts out. */
export const puts = ['next', 'focus', 'later', 'maybe'] as const;
export const putSchema = z.enum(puts);
export type Put = z.infer<typeof putSchema>;

export const putLabels: Record<Put, string> = { next: 'Next', focus: 'Focus', later: 'Later', maybe: 'Maybe' };

/** Where new tasks go, and in which list. `listId: null`: in no list. */
export const destinationSchema = z.object({ put: putSchema, listId: listIdSchema.nullable() });
export type Destination = z.infer<typeof destinationSchema>;

/** "Call the bank @ tomorrow 10:00" → the title and the typed time after the last " @ ". */
export const splitSchedule = (text: string): { readonly title: string; readonly when: string | null } => {
  const at = text.lastIndexOf(' @');
  return at === -1 ? { title: text, when: null } : { title: text.slice(0, at), when: text.slice(at + 2) };
};

/**
 * The fields of a new task that put it where it should go. A task with a time shows up by its time,
 * so it needs no star and doesn't go to Later. Maybe tasks have no time.
 */
export const destinationFields = (
  put: Put,
  listId: ListId | null,
  schedule: Schedule | null,
): Omit<z.input<typeof createTaskInput>, 'title'> => ({
  ...(listId === null ? {} : { listId }),
  ...(put === 'maybe'
    ? { maybe: { remindAt: null } }
    : {
        ...(schedule === null ? {} : { schedule }),
        ...(schedule !== null || put === 'next' ? {} : put === 'focus' ? { focused: true } : { later: true }),
      }),
});
