import { plural } from './format.ts';

const unitDays = { d: 1, w: 7, m: 30, y: 365 } as const;

/** "3", "3d", "2w", "1m", "1y" (also "3 days", "2 weeks"…) → days, or null when it isn't a length of time. */
export const parseDays = (text: string): number | null => {
  const match = /^\s*(\d{1,4})\s*(d|days?|w|wks?|weeks?|m|mos?|months?|y|yrs?|years?)?\s*$/i.exec(text);
  if (match === null) return null;
  const unit = (match[2]?.[0]?.toLowerCase() ?? 'd') as keyof typeof unitDays;
  const days = Number(match[1]) * unitDays[unit];
  return days >= 1 ? days : null;
};

/** A review interval: at most a year. */
export const parseInterval = (text: string): number | null => {
  const days = parseDays(text);
  return days !== null && days <= 365 ? days : null;
};

/** The shortest way to write an interval: 30 → "1m", 14 → "2w", 3 → "3d". */
export const formatInterval = (days: number): string =>
  days % 30 === 0 ? `${days / 30}m` : days % 7 === 0 ? `${days / 7}w` : `${days}d`;

const largestUnit = (days: number): readonly [number, string] =>
  days % 30 === 0 ? [days / 30, 'month'] : days % 7 === 0 ? [days / 7, 'week'] : [days, 'day'];

/** 1 → "every day", 14 → "every 2 weeks", 30 → "every month". */
export const describeInterval = (days: number): string => {
  const [n, unit] = largestUnit(days);
  return n === 1 ? `every ${unit}` : `every ${plural(n, unit)}`;
};

/** 1 → "a day", 14 → "2 weeks", 30 → "a month". */
export const intervalLength = (days: number): string => {
  const [n, unit] = largestUnit(days);
  return n === 1 ? `a ${unit}` : plural(n, unit);
};
