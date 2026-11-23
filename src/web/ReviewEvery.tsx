import { useEffect, useState } from 'react';
import { plural } from './format.ts';

const unitDays = { d: 1, w: 7, m: 30 } as const;

/** "3", "3d", "2w", "1m" (also "3 days", "2 weeks"…) → days, or null when it isn't an interval. */
export const parseInterval = (text: string): number | null => {
  const match = /^\s*(\d+)\s*(d|days?|w|wks?|weeks?|m|mos?|months?)?\s*$/i.exec(text);
  if (match === null) return null;
  const unit = (match[2]?.[0]?.toLowerCase() ?? 'd') as keyof typeof unitDays;
  const days = Number(match[1]) * unitDays[unit];
  return days >= 1 && days <= 365 ? days : null;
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

/** What ↑ and ↓ step through. */
const ladder = [1, 2, 3, 5, 7, 14, 21, 30, 60, 90, 180, 360];

const step = (days: number, direction: 1 | -1): number =>
  direction > 0
    ? (ladder.find((d) => d > days) ?? days)
    : ([...ladder].reverse().find((d) => d < days) ?? days);

export type IntervalInput = { readonly kind: 'valid'; readonly days: number } | { readonly kind: 'invalid' };

/**
 * A short text field for how often a waiting task comes back for review: type `3`, `3d`, `2w`
 * or `1m`, or use ↑/↓. `commit` decides when the parent hears about it: on every keystroke
 * (a form that submits later) or on blur and Enter (a field that saves straight away).
 */
export const ReviewEvery = ({
  id,
  days,
  commit,
  onChange,
  onKeyDown,
}: {
  id: string;
  days: number;
  commit: 'onEveryChange' | 'onBlur';
  onChange: (input: IntervalInput) => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
}) => {
  const [text, setText] = useState(formatInterval(days));
  // Resync only when the saved value changes from outside, keeping what the user typed otherwise.
  useEffect(() => {
    setText((current) => (parseInterval(current) === days ? current : formatInterval(days)));
  }, [days]);

  const parsed = parseInterval(text);

  const update = (next: string) => {
    setText(next);
    if (commit === 'onEveryChange') {
      const nextDays = parseInterval(next);
      onChange(nextDays === null ? { kind: 'invalid' } : { kind: 'valid', days: nextDays });
    }
  };

  const commitNow = () => {
    if (parsed === null) setText(formatInterval(days));
    else if (parsed !== days) onChange({ kind: 'valid', days: parsed });
  };

  return (
    <span className="review-every">
      <input
        id={id}
        className="text-input interval num"
        aria-label="Review every"
        aria-invalid={parsed === null}
        aria-describedby={`${id}-hint`}
        title="Type 3d, 2w or 1m. ↑ ↓ to step."
        value={text}
        onChange={(e) => update(e.target.value)}
        onBlur={commit === 'onBlur' ? commitNow : undefined}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const nextDays = step(parsed ?? days, e.key === 'ArrowUp' ? 1 : -1);
            update(formatInterval(nextDays));
            if (commit === 'onBlur') onChange({ kind: 'valid', days: nextDays });
            return;
          }
          if (e.key === 'Enter' && commit === 'onBlur') commitNow();
          onKeyDown?.(e);
        }}
      />
      <span id={`${id}-hint`} className={`interval-hint${parsed === null ? ' is-invalid' : ''}`}>
        {parsed === null ? 'type 3d, 2w or 1m' : describeInterval(parsed)}
      </span>
    </span>
  );
};
