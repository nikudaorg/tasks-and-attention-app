import { useEffect, useState } from 'react';
import { describeInterval, formatInterval, parseInterval } from './interval.ts';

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
