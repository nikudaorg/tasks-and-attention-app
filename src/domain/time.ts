import { z } from 'zod';

export const timestampSchema = z.iso.datetime().brand<'Timestamp'>();
export type Timestamp = z.infer<typeof timestampSchema>;

export const toTimestamp = (date: Date): Timestamp => date.toISOString() as Timestamp;

/** A calendar day, "2026-11-28", in whatever time zone the owner is in. */
export const daySchema = z.iso.date().brand<'Day'>();
export type Day = z.infer<typeof daySchema>;

/** Any time the owner sets in the future: a day, or an exact moment. A day means 8:00 on it. */
export const momentSchema = z.union([daySchema, timestampSchema]);
export type Moment = z.infer<typeof momentSchema>;

export const isDay = (moment: Moment): moment is Day => !moment.includes('T');

const DAY_STARTS_AT_HOUR = 8;

export const timeZoneSchema = z
  .string()
  .refine((zone) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: zone });
      return zone !== '';
    } catch {
      return false;
    }
  }, 'Not a time zone.')
  .brand<'TimeZone'>();
export type TimeZone = z.infer<typeof timeZoneSchema>;

export const systemTimeZone = (): TimeZone => timeZoneSchema.parse(Intl.DateTimeFormat().resolvedOptions().timeZone);

const formatters = new Map<TimeZone, Intl.DateTimeFormat>();

const formatterFor = (zone: TimeZone): Intl.DateTimeFormat => {
  const known = formatters.get(zone);
  if (known !== undefined) return known;
  const made = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  });
  formatters.set(zone, made);
  return made;
};

/** What the zone's wall clock shows at `ms`, as if that clock were in UTC. */
const wallClock = (ms: number, zone: TimeZone): number => {
  const parts = Object.fromEntries(formatterFor(zone).formatToParts(ms).map((p) => [p.type, Number(p.value)]));
  return Date.UTC(parts['year'] as number, (parts['month'] as number) - 1, parts['day'], parts['hour'], parts['minute'], parts['second']);
};

const dayMs = (day: Day): number => Date.parse(`${day}T00:00:00Z`);
const toDay = (ms: number): Day => new Date(ms).toISOString().slice(0, 10) as Day;

const atHour = (day: Day, hour: number, zone: TimeZone): Timestamp => {
  const wanted = dayMs(day) + hour * 3_600_000;
  // The zone's offset can differ between the first guess and the answer, around a clock change.
  const guess = wanted - (wallClock(wanted, zone) - wanted);
  return toTimestamp(new Date(guess - (wallClock(guess, zone) - wanted)));
};

/** When the moment comes. */
export const instantOf = (moment: Moment, zone: TimeZone): Timestamp =>
  isDay(moment) ? atHour(moment, DAY_STARTS_AT_HOUR, zone) : moment;

export const dayIn = (at: Timestamp, zone: TimeZone): Day => toDay(wallClock(Math.floor(Date.parse(at) / 1000) * 1000, zone));

export const addDays = (day: Day, days: number): Day => toDay(dayMs(day) + days * 86_400_000);

/** The same day `months` later, or the last day of that month when it is shorter. */
const addMonths = (day: Day, months: number): Day => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return toDay(Date.UTC(y, m - 1 + months, Math.min(d, lastDay)));
};

/** The midnight that ends the day. */
export const endOfDay = (day: Day, zone: TimeZone): Timestamp => atHour(addDays(day, 1), 0, zone);

// ---------- lengths of time ----------

export const intervalUnits = ['min', 'h', 'd', 'm'] as const;
export const intervalSchema = z.object({ count: z.number().int().min(1), unit: z.enum(intervalUnits) });
/** A length of time. `m` is months; weeks are stored as days, and years as months. */
export type Interval = Readonly<z.infer<typeof intervalSchema>>;

const TEN_YEARS_MIN = 10 * 366 * 24 * 60;
const unitMinutes = { min: 1, h: 60, d: 1440, m: 30 * 1440 } as const;

const unitNames: readonly (readonly [RegExp, Interval['unit'], number])[] = [
  [/^(min|mins|minutes?)$/, 'min', 1],
  [/^(h|hrs?|hours?)$/, 'h', 1],
  [/^(d|days?)$/, 'd', 1],
  [/^(w|wks?|weeks?)$/, 'd', 7],
  [/^(m|mos?|months?)$/, 'm', 1],
  [/^(y|yrs?|years?)$/, 'm', 12],
];

const bounded = (interval: Interval): Interval | null =>
  interval.count >= 1 && interval.count * unitMinutes[interval.unit] <= TEN_YEARS_MIN ? interval : null;

/** "7min", "7h", "1.5h", "1h30", "7d", "2w", "7m" (months), "1y". `null` when it isn't a length of time. */
export const parseInterval = (text: string): Interval | null => {
  const compact = text.toLowerCase().replace(/\s+/g, '');
  const hoursAndMinutes = /^(\d{1,3})h(\d{1,2})(?:m|mins?|minutes?)?$/.exec(compact);
  if (hoursAndMinutes !== null) {
    return bounded({ count: Number(hoursAndMinutes[1]) * 60 + Number(hoursAndMinutes[2]), unit: 'min' });
  }
  const match = /^(\d{1,5}(?:\.\d+)?)([a-z]+)$/.exec(compact);
  if (match === null) return null;
  const named = unitNames.find(([pattern]) => pattern.test(match[2] as string));
  if (named === undefined) return null;
  const count = Number(match[1]) * named[2];
  if (Number.isInteger(count)) return bounded({ count, unit: named[1] });
  return named[1] === 'h' ? bounded({ count: Math.round(count * 60), unit: 'min' }) : null;
};

/** The moment that far from now. Minutes and hours give an exact time; days and months give a day. */
export const after = (interval: Interval, now: Timestamp, zone: TimeZone): Moment => {
  switch (interval.unit) {
    case 'min':
    case 'h':
      return toTimestamp(new Date(Date.parse(now) + interval.count * unitMinutes[interval.unit] * 60_000));
    case 'd':
      return addDays(dayIn(now, zone), interval.count);
    case 'm':
      return addMonths(dayIn(now, zone), interval.count);
  }
};

/** The biggest unit that keeps the count whole: 14 days is 2 weeks. */
const inLargestUnit = ({ count, unit }: Interval): { readonly count: number; readonly short: string; readonly word: string } => {
  switch (unit) {
    case 'min':
      return count % 60 === 0 ? { count: count / 60, short: 'h', word: 'hour' } : { count, short: 'min', word: 'minute' };
    case 'h':
      return { count, short: 'h', word: 'hour' };
    case 'd':
      return count % 7 === 0 ? { count: count / 7, short: 'w', word: 'week' } : { count, short: 'd', word: 'day' };
    case 'm':
      return count % 12 === 0 ? { count: count / 12, short: 'y', word: 'year' } : { count, short: 'm', word: 'month' };
  }
};

/** The shortest way to write it; `parseInterval` reads it back. */
export const formatInterval = (interval: Interval): string => {
  const { count, short } = inLargestUnit(interval);
  return `${count}${short}`;
};

/** "a day", "2 weeks", "an hour". */
export const intervalLength = (interval: Interval): string => {
  const { count, word } = inLargestUnit(interval);
  return count === 1 ? `${word === 'hour' ? 'an' : 'a'} ${word}` : `${count} ${word}s`;
};

/** "every day", "every 2 weeks". */
export const describeInterval = (interval: Interval): string => {
  const { count, word } = inLargestUnit(interval);
  return count === 1 ? `every ${word}` : `every ${count} ${word}s`;
};

/** How long until a waiting task asks again, unless another interval is chosen. */
export const DEFAULT_AGAIN: Interval = { count: 1, unit: 'd' };
