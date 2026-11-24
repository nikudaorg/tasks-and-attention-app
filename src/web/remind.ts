import { parseDays } from './interval.ts';
import { addLocalDays, parseFutureDay } from './when.ts';

const MAX_DAYS = 3650;

export type ParsedRemind =
  | { readonly kind: 'empty' }
  | { readonly kind: 'valid'; readonly at: Date }
  | { readonly kind: 'invalid'; readonly reason: string };

/**
 * Reads when to be reminded: "2w", "3 months", "in 10 days", "fri", "28.11", "nov 28", "2027-03-01".
 * Reminders are for a day and come due as that day starts, in the viewer's time zone.
 */
export const parseRemind = (text: string, now: Date): ParsedRemind => {
  const trimmed = text.trim().replace(/^in\s+/i, '');
  if (trimmed === '') return { kind: 'empty' };
  const days = parseDays(trimmed);
  const at = days === null ? parseFutureDay(trimmed, now) : days <= MAX_DAYS ? addLocalDays(now, days) : null;
  return at === null || Number.isNaN(at.getTime())
    ? { kind: 'invalid', reason: 'type 2w, fri, 28.11…' }
    : { kind: 'valid', at };
};

/** The text that would parse back to this day, for editing. */
export const remindToText = (at: Date): string => `${at.getDate()}.${at.getMonth() + 1}.${at.getFullYear()}`;
