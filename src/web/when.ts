import { after, instantOf, isDay, parseInterval, toTimestamp, type Day, type Moment, type Schedule } from '../domain/index.ts';
import { relativeDay } from './format.ts';
import { localZone } from './zone.ts';

/**
 * Reads any time typed into the app, in the viewer's local time zone: a day ("fri", "28.11", "nov 28"),
 * a day and time ("28.11 10:00", "fri 3pm", "15:00"), or how far ahead ("in 7 min", "in 7h", "in 7d",
 * "in 7m" for months; a lone "7d" works too). Times use ":", dates use "." (day.month) or ISO.
 * The result is always a day or an exact time.
 */

export const DEFAULT_SLOT_MINUTES = 30;
const MIN_MINUTES = 5;
const MAX_MINUTES = 24 * 60;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

type Invalid = { readonly kind: 'invalid'; readonly reason: string };

/** Something to plan a task for: a day, or a slot. */
export type ParsedWhen = { readonly kind: 'empty' } | { readonly kind: 'valid'; readonly schedule: Schedule } | Invalid;

/** A moment still to come. */
export type ParsedMoment = { readonly kind: 'empty' } | { readonly kind: 'valid'; readonly moment: Moment } | Invalid;

/** What to type, shown in empty time fields. */
export const MOMENT_PLACEHOLDER = 'in 3d, fri, 28.11 15:00';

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
const pad = (n: number): string => String(n).padStart(2, '0');
const toDay = (d: Date): Day => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` as Day;
const fromDay = (day: Day): Date => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};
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

/** `null` when there is no such day, like 31 February. */
const calendarDay = (year: number, month: number, day: number): Date | null => {
  const date = new Date(year, month, day);
  return date.getMonth() === month && date.getDate() === day ? date : null;
};

/** A date written without a year is the next one to come. */
const comingDay = (month: number, day: number, now: Date): Date | null => {
  const thisYear = calendarDay(now.getFullYear(), month, day);
  return thisYear !== null && thisYear >= startOfDay(now) ? thisYear : calendarDay(now.getFullYear() + 1, month, day);
};

/** "28.11", "28.11.2027", "2026-11-28". */
const parseNumericDate = (token: string, now: Date): Date | null => {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(token);
  if (iso !== null) return calendarDay(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const dm = /^(\d{1,2})\.(\d{1,2})(?:\.(\d{2}|\d{4}))?$/.exec(token);
  if (dm === null || Number(dm[2]) > 12) return null;
  const [day, month] = [Number(dm[1]), Number(dm[2]) - 1];
  if (dm[3] === undefined) return comingDay(month, day, now);
  return calendarDay(Number(dm[3].length === 2 ? `20${dm[3]}` : dm[3]), month, day);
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
    const day = comingDay(month, Number(next), now);
    return day === null ? null : fixed(day, 2);
  }
  if (/^\d{1,2}$/.test(token) && next !== undefined && monthIndex(next) !== null && mayStartWithNumber) {
    const nextAfter = tokens[i + 2];
    // "28 nov" is a date; "9 nov" could also be a time followed by a month, but dates read first.
    if (nextAfter === undefined || parseClock(nextAfter) !== null || parseDuration(nextAfter) !== null || nextAfter === 'at') {
      const day = comingDay(monthIndex(next) as number, Number(token), now);
      return day === null ? null : fixed(day, 2);
    }
  }
  const numericDate = parseNumericDate(token, now);
  return numericDate === null ? null : fixed(numericDate, 1);
};

type Reading =
  | { readonly kind: 'empty' }
  | { readonly kind: 'day'; readonly day: Date }
  /** `minutes: null`: no length was typed. */
  | { readonly kind: 'time'; readonly start: Date; readonly minutes: number | null }
  | Invalid;

const invalid = (reason: string): Invalid => ({ kind: 'invalid', reason });

/** `slotMinutes`: how long a time without a length lasts, so whether it is over already. */
const read = (text: string, now: Date, slotMinutes: number): Reading => {
  const typed = tokenize(text);
  if (typed.length === 0) return { kind: 'empty' };
  // A lone length of time, like "7d", means that far ahead.
  const tokens = parseInterval(typed.join('')) === null ? typed : ['in', typed.join('')];

  let day: DayChoice = { kind: 'implicit' };
  let clock: Clock | null = null;
  let endClock: Clock | null = null;
  let minutes: number | null = null;
  let exact: Date | null = null;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] as string;
    const next = tokens[i + 1];
    if (token === 'at' || token === 'for' || token === 'on') continue;
    if (token === 'now') {
      exact = now;
      continue;
    }
    if (token === 'in' || token.startsWith('+')) {
      // "in 7d", "in 7 days", "+7d", "+ 7d"
      const parts = token.length > 1 && token !== 'in' ? [token.slice(1), next] : [next, tokens[i + 2]];
      const [one, two] = parts;
      const alone = one === undefined ? null : parseInterval(one);
      const pair = one === undefined || two === undefined || !/^\d+$/.test(one) ? null : parseInterval(`${one}${two}`);
      const ahead = alone ?? pair;
      if (ahead === null) return invalid(`Didn't understand “${token === 'in' ? `in ${next ?? ''}`.trim() : token}”. Try “in 2h” or “in 3d”.`);
      const moment = after(ahead, toTimestamp(now), localZone);
      if (ahead.unit === 'd' || ahead.unit === 'm') day = { kind: 'fixed', day: fromDay(moment as Day) };
      else exact = new Date(moment);
      i += (token.length > 1 && token !== 'in' ? 0 : 1) + (alone === null ? 1 : 0);
      continue;
    }
    const readDayHere = readDay(tokens, i, now, clock === null);
    if (readDayHere !== null) {
      day = readDayHere.day;
      i += readDayHere.used - 1;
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
    return invalid(`Didn't understand “${token}”.`);
  }

  if (exact !== null) {
    if (clock !== null || day.kind !== 'implicit') return invalid('Use either a time or “in …”, not both.');
    return { kind: 'time', start: floorMinute(exact), minutes };
  }
  if (clock === null) {
    if (day.kind === 'implicit') return invalid('Add a day or a time, e.g. fri 15:00.');
    if (minutes !== null) return invalid('Add a time too, e.g. 9:30.');
    if (day.kind === 'weekday') return { kind: 'day', day: addDays(startOfDay(now), ((day.index - now.getDay() + 6) % 7) + 1) };
    return day.day < startOfDay(now) ? invalid('That day has passed.') : { kind: 'day', day: day.day };
  }

  const at = (d: Date, c: Clock) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), c.h, c.m);
  const length = (start: Date): number | null => {
    if (endClock === null) return minutes;
    let end = at(start, endClock);
    if (end <= start) end = new Date(end.getTime() + DAY);
    return Math.round((end.getTime() - start.getTime()) / MINUTE);
  };
  const over = (base: Date): boolean => {
    const start = at(base, clock);
    return start.getTime() + (length(start) ?? slotMinutes) * MINUTE <= now.getTime();
  };

  let base: Date;
  switch (day.kind) {
    case 'fixed':
      base = day.day;
      if (over(base)) return invalid('That time has passed.');
      break;
    case 'weekday':
      base = addDays(startOfDay(now), (day.index - now.getDay() + 7) % 7);
      if (over(base)) base = addDays(base, 7);
      break;
    case 'implicit':
      // A time already over today means the next one.
      base = startOfDay(now);
      if (over(base)) base = addDays(base, 1);
      break;
  }
  const start = at(base, clock);
  return { kind: 'time', start, minutes: length(start) };
};

/** What to plan a task for. A time without a length is a slot of 30 minutes; a slot may have begun already. */
export const parseWhen = (text: string, now: Date): ParsedWhen => {
  const reading = read(text, now, DEFAULT_SLOT_MINUTES);
  switch (reading.kind) {
    case 'empty':
    case 'invalid':
      return reading;
    case 'day':
      return { kind: 'valid', schedule: { start: toDay(reading.day) } };
    case 'time': {
      const minutes = reading.minutes ?? DEFAULT_SLOT_MINUTES;
      return minutes < MIN_MINUTES || minutes > MAX_MINUTES
        ? invalid('A slot is 5 minutes to 24 hours long.')
        : { kind: 'valid', schedule: { start: toTimestamp(reading.start), minutes } };
    }
  }
};

/** A moment to be reminded at. */
export const parseMoment = (text: string, now: Date): ParsedMoment => {
  const reading = read(text, now, 0);
  switch (reading.kind) {
    case 'empty':
    case 'invalid':
      return reading;
    case 'day': {
      const moment = toDay(reading.day);
      return new Date(instantOf(moment, localZone)) > now ? { kind: 'valid', moment } : invalid('It is past 8:00 today. Add a time.');
    }
    case 'time':
      if (reading.minutes !== null) return invalid('Type just the day and time.');
      return reading.start > now ? { kind: 'valid', moment: toTimestamp(reading.start) } : invalid('That time has passed.');
  }
};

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
  return h === 0 ? `${m}min` : m === 0 ? `${h}h` : `${h}h${m}`;
};

export const slotTimes = (start: Date, minutes: number): string =>
  `${time(start)}–${time(new Date(start.getTime() + minutes * MINUTE))}`;

/** "Today 15:00–15:30", "Tue 25 Nov 9:30–10:30", or just "Tue 25 Nov" for a whole day. */
export const formatSchedule = (schedule: Schedule, now: Date): string => {
  if (!('minutes' in schedule)) return dayLabel(fromDay(schedule.start), now);
  const start = new Date(schedule.start);
  return `${dayLabel(start, now)} ${slotTimes(start, schedule.minutes)}`;
};

/** "Fri, Nov 28" or "Fri, Nov 28 15:00". */
export const formatMoment = (moment: Moment, now: Date): string => {
  if (isDay(moment)) return dayLabel(fromDay(moment), now);
  const at = new Date(moment);
  return `${dayLabel(at, now)} ${time(at)}`;
};

/** How far off the moment is, in as few words as tell it apart: "in 25 min", "today 15:00", "in 3 days". */
export const relativeMoment = (moment: Moment, now: Date): string => {
  const instant = instantOf(moment, localZone);
  const minutes = minutesBetween(now, new Date(instant));
  if (isDay(moment)) return relativeDay(instant, now);
  if (minutes >= 0 && minutes < 60) return `in ${Math.max(minutes, 1)} min`;
  const day = relativeDay(instant, now);
  return day === 'today' || day === 'tomorrow' ? `${day} ${time(new Date(instant))}` : day;
};

const dayText = (day: Date, now: Date): string => {
  const diff = Math.round((startOfDay(day).getTime() - startOfDay(now).getTime()) / DAY);
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  return `${day.getDate()}.${day.getMonth() + 1}.${day.getFullYear()}`;
};

/** The text that would parse back to this moment, for editing: "tomorrow", "28.11.2026 9:30". */
export const momentToText = (moment: Moment, now: Date): string => {
  if (isDay(moment)) return dayText(fromDay(moment), now);
  const at = new Date(moment);
  return `${dayText(at, now)} ${at.getHours()}:${pad(at.getMinutes())}`;
};

/** The same for a plan: "today 15:00 30min", "25.11.2026". */
export const scheduleToText = (schedule: Schedule, now: Date): string =>
  'minutes' in schedule ? `${momentToText(schedule.start, now)} ${formatDuration(schedule.minutes)}` : momentToText(schedule.start, now);

/** "in 25 min", "in 3h", "20 min left". */
export const minutesBetween = (from: Date, to: Date): number => Math.round((to.getTime() - from.getTime()) / MINUTE);

export const humanMinutes = (minutes: number): string =>
  minutes < 60 ? `${minutes} min` : minutes % 60 === 0 ? `${minutes / 60}h` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
