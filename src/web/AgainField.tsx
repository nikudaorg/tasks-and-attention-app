import { useEffect, useState } from 'react';
import { describeInterval, formatInterval, parseInterval, type Interval } from '../domain/index.ts';

/** What ↑ and ↓ step through. */
const ladder = ['30min', '1h', '3h', '1d', '2d', '3d', '5d', '1w', '2w', '3w', '1m', '2m', '3m', '6m', '1y'];

const step = (text: string, direction: 1 | -1): string => {
  const at = ladder.indexOf(text);
  return at === -1 ? '1d' : (ladder[at + direction] ?? text);
};

/** "3d", "2w", "every 2 hours"; a bare number is days. */
export const parseAgain = (text: string): Interval | null => {
  const trimmed = text.trim().replace(/^(in|every)\s+/i, '');
  return parseInterval(/^\d+$/.test(trimmed) ? `${trimmed}d` : trimmed);
};

/**
 * A short text field for how long until a waiting task asks again: type `30min`, `2h`, `3d`, `2w` or `1m`,
 * or use ↑/↓. The parent holds the text; `onStep` hears about arrow steps, which are complete as they are.
 */
export const AgainInput = ({
  id,
  text,
  onText,
  onStep,
  onBlur,
  onKeyDown,
}: {
  id: string;
  text: string;
  onText: (text: string) => void;
  onStep?: (text: string) => void;
  onBlur?: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
}) => {
  const parsed = parseAgain(text);
  return (
    <span className="again-input">
      <input
        id={id}
        className="text-input interval num"
        aria-label="Then remind me again every"
        aria-invalid={parsed === null}
        aria-describedby={`${id}-hint`}
        autoComplete="off"
        title="How long until it asks again: 30min, 2h, 3d, 2w or 1m (months). ↑ ↓ to step."
        value={text}
        onChange={(e) => onText(e.target.value)}
        onBlur={onBlur}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const next = step(parsed === null ? text : formatInterval(parsed), e.key === 'ArrowUp' ? 1 : -1);
            onText(next);
            onStep?.(next);
            return;
          }
          onKeyDown(e);
        }}
      />
      <span id={`${id}-hint`} className={`time-hint${parsed === null ? ' is-invalid' : ''}`}>
        {parsed === null ? 'type 2h, 3d, 2w or 1m' : describeInterval(parsed)}
      </span>
    </span>
  );
};

/** A saved interval. Saves on Enter, on ↑/↓, or when you leave the field. */
export const AgainField = ({ id, again, onSave }: { id: string; again: Interval; onSave: (again: Interval) => void }) => {
  const savedText = formatInterval(again);
  const [text, setText] = useState(savedText);
  useEffect(() => {
    setText(savedText);
  }, [savedText]);
  const save = (typed: string) => {
    const parsed = parseAgain(typed);
    if (parsed === null || formatInterval(parsed) === savedText) setText(savedText);
    else onSave(parsed);
  };
  return (
    <AgainInput
      id={id}
      text={text}
      onText={setText}
      onStep={save}
      onBlur={() => save(text)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') save(text);
      }}
    />
  );
};
