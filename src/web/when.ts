/**
 * Reads typed times like "15:00", "tomorrow 9:30 1h", "fri 14-15:30", "28.11 10:00",
 * "nov 28 3pm", "in 2h" or "now", in the viewer's local time zone. Times use ":",
 * dates use "." (day.month) or ISO. A slot without a length lasts 30 minutes.
 */

export const DEFAULT_SLOT_MINUTES = 30;
const MAX_MINUTES = 24 * 60;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export type ParsedWhen =
  | { readonly kind: 'empty' }
  | { readonly kind: 'valid'; readonly start: Date; readonly minutes: number }
  | { readonly kind: 'invalid'; readonly reason: string };

const weekdays = [
  ['sun', 'sunday'],
  ['mon', 'monday'],
  ['tue', 'tues', 'tuesday'],
  ['wed', 'weds', 'wednesday'],
  ['thu', 'thur', 'thurs', 'thursday'],
  ['fri', 'friday'],
  ['sat', 'saturday'],
] as const;

const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'] as const;

const monthIndex = (token: string): number | null => {
  const i = months.findIndex((m) => token.startsWith(m) && (token.length <= 3 || /^[a-z]+$/.test(token)));
  return i === -1 || token.length < 3 ? null : i;
};

const weekdayIndex = (token: string): number | null => {
  const i = weekdays.findIndex((names) => (names as readonly string[]).includes(token));
  return i === -1 ? null : i;
};

const startOfDay = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, days: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
const floorMinute = (d: Date): Date => new Date(Math.floor(d.getTime() / MINUTE) * MINUTE);

type Clock = { readonly h: number; readonly m: number };

/** "9", "09:30", "3pm", "3:30pm", "noon", "midnight". Times use ":"; "." is for dates. */
const parseClock = (token: string): Clock | null => {
  if (token === 'noon') return { h: 12, m: 0 };
  if (token === 'midnight') return { h: 0, m: 0 };
  const match = /^(\d{1,2})(?::(\d{2}))?(am|pm)?$/.exec(token);
  if (match === null) return null;
  let h = Number(match[1]);
  const m = match[2] === undefined ? 0 : Number(match[2]);
  if (match[3] !== undefined) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (match[3] === 'pm' ? 12 : 0);
  }
  return h <= 23 && m <= 59 ? { h, m } : null;
};

/** "30m", "1h", "1h30m", "1h30", "1.5h", "90min". */
const parseDuration = (token: string): number | null => {
  const match = /^(?:(\d+(?:\.\d+)?)h(?:rs?|ours?)?)?(?:(\d+)(?:m|mins?|minutes?)?)?$/.exec(token);
  if (match === null || (match[1] === undefined && match[2] === undefined)) return null;
  if (match[1] === undefined && !/[a-z]$/.test(token)) return null; // a bare number is not a duration
  const minutes = Math.round(Number(match[1] ?? 0) * 60) + Number(match[2] ?? 0);
  return minutes > 0 ? minutes : null;
};

/** "28.11", "28.11.2027", "2026-11-28". */
const parseNumericDate = (token: string, now: Date): Date | null => {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(token);
  if (iso !== null) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const dm = /^(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?$/.exec(token);
  if (dm === null || Number(dm[2]) > 12) return null;
  const year = dm[3] === undefined ? now.getFullYear() : Number(dm[3].length === 2 ? `20${dm[3]}` : dm[3]);
  return new Date(year, Number(dm[2]) - 1, Number(dm[1]));
};

type DayChoice =
  | { readonly kind: 'implicit' }
  | { readonly kind: 'fixed'; readonly day: Date }
  | { readonly kind: 'weekday'; readonly index: number };

const tokenize = (text: string): string[] =>
  text.toLowerCase().replace(/,/g, ' ').replace(/\s*[–—-]\s*/g, '-').split(/\s+/).filter((t) => t !== '');

/** Reads a day starting at `tokens[i]`: "today", "fri", "nov 28", "28 nov", "28.11", "2026-11-28". */
const readDay = (
  tokens: readonly string[],
  i: number,
  now: Date,
  mayStartWithNumber: boolean,
): { readonly day: Exclude<DayChoice, { kind: 'implicit' }>; readonly used: number } | null => {
  const token = tokens[i] as string;
  const next = tokens[i + 1];
  const fixed = (day: Date, used: number) => ({ day: { kind: 'fixed', day }, used }) as const;
  if (token === 'today' || token === 'tod') return fixed(startOfDay(now), 1);
  if (['tomorrow', 'tmr', 'tmrw', 'tom'].includes(token)) return fixed(addDays(startOfDay(now), 1), 1);
  const weekday = weekdayIndex(token);
  if (weekday !== null) return { day: { kind: 'weekday', index: weekday }, used: 1 };
  const month = monthIndex(token);
  if (month !== null && next !== undefined && /^\d{1,2}$/.test(next)) {
    return fixed(new Date(now.getFullYear(), month, Number(next)), 2);
  }
  if (/^\d{1,2}$/.test(token) && next !== undefined && monthIndex(next) !== null && mayStartWithNumber) {
    const nextAfter = tokens[i + 2];
    // "28 nov" is a date; "9 nov" could also be a time followed by a month, but dates read first.
    if (nextAfter === undefined || parseClock(nextAfter) !== null || parseDuration(nextAfter) !== null || nextAfter === 'at') {
      return fixed(new Date(now.getFullYear(), monthIndex(next) as number, Number(token)), 2);
    }
  }
  const numericDate = parseNumericDate(token, now);
  return numericDate === null ? null : fixed(numericDate, 1);
};

/** The whole text as one day after today. A date without a year, or a weekday, means the next one. */
export const parseFutureDay = (text: string, now: Date): Date | null => {
  const tokens = tokenize(text);
  if (tokens.length === 0) return null;
  const read = readDay(tokens, 0, now, true);
  if (read === null || read.used !== tokens.length) return null;
  const today = startOfDay(now);
  if (read.day.kind === 'weekday') return addDays(today, ((read.day.index - now.getDay() + 6) % 7) + 1);
  const { day } = read.day;
  if (day > today) return day;
  const isDateWithoutYear = /^\d{1,2}\.\d{1,2}$/.test(tokens[0] as string) || read.used === 2;
  return isDateWithoutYear ? new Date(day.getFullYear() + 1, day.getMonth(), day.getDate()) : null;
};

export const addLocalDays = (now: Date, days: number): Date => addDays(startOfDay(now), days);

export const parseWhen = (text: string, now: Date): ParsedWhen => {
  const tokens = tokenize(text);
  if (tokens.length === 0) return { kind: 'empty' };

  let day: DayChoice = { kind: 'implicit' };
  let clock: Clock | null = null;
  let endClock: Clock | null = null;
  let minutes: number | null = null;
  let offset: number | null = null;
  let startNow = false;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] as string;
    const next = tokens[i + 1];
    if (token === 'at' || token === 'for' || token === 'on') continue;
    if (token === 'now') {
      startNow = true;
      continue;
    }
    if ((token === 'in' || token === '+') && next !== undefined) {
      const d = parseDuration(next) ?? (tokens[i + 2] !== undefined ? parseDuration(`${next}${tokens[i + 2]}`) : null);
      if (d === null) return { kind: 'invalid', reason: `Didn't understand “in ${next}”. Try “in 2h”.` };
      offset = d;
      i += parseDuration(next) === null ? 2 : 1;
      continue;
    }
    if (token.startsWith('+')) {
      const d = parseDuration(token.slice(1));
      if (d === null) return { kind: 'invalid', reason: `Didn't understand “${token}”. Try “+2h”.` };
      offset = d;
      continue;
    }
    const read = readDay(tokens, i, now, clock === null);
    if (read !== null) {
      day = read.day;
      i += read.used - 1;
      continue;
    }
    if (token.includes('-')) {
      const [a, b] = token.split('-');
      const from = parseClock(a ?? '');
      const to = parseClock(b ?? '');
      if (from !== null && to !== null && clock === null) {
        clock = from;
        endClock = to;
        continue;
      }
    }
    const asClock: Clock | null = clock === null ? parseClock(token) : null;
    if (asClock !== null) {
      clock = asClock;
      continue;
    }
    const asDuration = parseDuration(token);
    if (asDuration !== null) {
      minutes = asDuration;
      continue;
    }
    return { kind: 'invalid', reason: `Didn't understand “${token}”.` };
  }

  if (offset !== null || startNow) {
    if (clock !== null || day.kind !== 'implicit') {
      return { kind: 'invalid', reason: 'Use either a time or “in …”, not both.' };
    }
    return finish(floorMinute(new Date(now.getTime() + (offset ?? 0) * MINUTE)), minutes ?? DEFAULT_SLOT_MINUTES);
  }
  if (clock === null) {
    return { kind: 'invalid', reason: day.kind === 'implicit' ? 'Add a time, e.g. 15:00.' : 'Add a time too, e.g. 9:30.' };
  }

  const at = (d: Date, c: Clock) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), c.h, c.m);
  const length = (start: Date): number | null => {
    if (endClock === null) return minutes ?? DEFAULT_SLOT_MINUTES;
    let end = at(start, endClock);
    if (end <= start) end = new Date(end.getTime() + DAY);
    return Math.round((end.getTime() - start.getTime()) / MINUTE);
  };

  let base: Date;
  switch (day.kind) {
    case 'fixed':
      base = day.day;
      break;
    case 'weekday': {
      const ahead = (day.index - now.getDay() + 7) % 7;
      base = addDays(startOfDay(now), ahead);
      const slotMinutes = length(at(base, clock)) ?? 0;
      if (at(base, clock).getTime() + slotMinutes * MINUTE <= now.getTime()) base = addDays(base, 7);
      break;
    }
    case 'implicit': {
      base = startOfDay(now);
      const slotMinutes = length(at(base, clock)) ?? 0;
      // A time already over today means the next one.
      if (at(base, clock).getTime() + slotMinutes * MINUTE <= now.getTime()) base = addDays(base, 1);
      break;
    }
  }
  const start = at(base, clock);
  const slot = length(start);
  return slot === null ? { kind: 'invalid', reason: 'That range ends before it starts.' } : finish(start, slot);
};

const finish = (start: Date, minutes: number): ParsedWhen =>
  minutes < 5 || minutes > MAX_MINUTES
    ? { kind: 'invalid', reason: 'A slot is 5 minutes to 24 hours long.' }
    : { kind: 'valid', start, minutes };

// ---------- formatting ----------

const time = (d: Date): string => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** "Today", "Tomorrow", "Yesterday", or "Tue 25 Nov". */
export const dayLabel = (d: Date, now: Date): string => {
  const diff = Math.round((startOfDay(d).getTime() - startOfDay(now).getTime()) / DAY);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
};

export const formatDuration = (minutes: number): string => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h${m}m`;
};

export const slotTimes = (start: Date, minutes: number): string =>
  `${time(start)}–${time(new Date(start.getTime() + minutes * MINUTE))}`;

/** "Today 15:00–15:30", "Tue 25 Nov 9:30–10:30". */
export const formatSlot = (start: Date, minutes: number, now: Date): string =>
  `${dayLabel(start, now)} ${slotTimes(start, minutes)}`;

/** The text that would parse back to this slot, for editing: "today 15:00 30m", "25.11 9:30 1h". */
export const slotToText = (start: Date, minutes: number, now: Date): string => {
  const diff = Math.round((startOfDay(start).getTime() - startOfDay(now).getTime()) / DAY);
  const dayPart =
    diff === 0
      ? 'today'
      : diff === 1
        ? 'tomorrow'
        : `${start.getDate()}.${start.getMonth() + 1}${start.getFullYear() === now.getFullYear() ? '' : `.${start.getFullYear()}`}`;
  const clock = `${start.getHours()}:${String(start.getMinutes()).padStart(2, '0')}`;
  return `${dayPart} ${clock} ${formatDuration(minutes)}`;
};

/** "in 25 min", "in 3h", "20 min left". */
export const minutesBetween = (from: Date, to: Date): number => Math.round((to.getTime() - from.getTime()) / MINUTE);

export const humanMinutes = (minutes: number): string =>
  minutes < 60 ? `${minutes} min` : minutes % 60 === 0 ? `${minutes / 60}h` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
