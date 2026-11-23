import { useEffect, useState } from 'react';

const presets = [
  { days: 1, label: 'every day' },
  { days: 2, label: 'every 2 days' },
  { days: 3, label: 'every 3 days' },
  { days: 7, label: 'every week' },
  { days: 14, label: 'every 2 weeks' },
  { days: 30, label: 'every month' },
] as const;

const CUSTOM = 'custom';

const isPreset = (days: number): boolean => presets.some((p) => p.days === days);

const parseDays = (text: string): number | null => {
  const n = Number(text);
  return Number.isInteger(n) && n >= 1 && n <= 365 ? n : null;
};

/**
 * How often a waiting task comes back for review. Presets cover the common cases;
 * "Custom…" reveals a number field. `onChange` fires only with a valid number of days:
 * immediately for a preset; for a custom value either on every valid keystroke (a form
 * that submits later) or on blur and Enter (a field that saves straight away).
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
  onChange: (days: number) => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
}) => {
  const [custom, setCustom] = useState(!isPreset(days));
  const [text, setText] = useState(String(days));
  useEffect(() => {
    setText(String(days));
  }, [days]);

  const commitText = () => {
    const parsed = parseDays(text);
    if (parsed === null) setText(String(days));
    else if (parsed !== days) onChange(parsed);
  };

  return (
    <span className="review-every">
      <select
        id={id}
        className="select"
        aria-label="Review how often"
        value={custom ? CUSTOM : String(days)}
        onKeyDown={onKeyDown}
        onChange={(e) => {
          if (e.target.value === CUSTOM) return setCustom(true);
          setCustom(false);
          onChange(Number(e.target.value));
        }}
      >
        {presets.map((p) => (
          <option key={p.days} value={p.days}>{p.label}</option>
        ))}
        <option value={CUSTOM}>Custom…</option>
      </select>
      {custom && (
        <>
          <input
            className="text-input days num"
            aria-label="Review every how many days"
            inputMode="numeric"
            autoFocus
            value={text}
            onChange={(e) => {
              const next = e.target.value.replace(/\D/g, '');
              setText(next);
              const parsed = parseDays(next);
              if (commit === 'onEveryChange' && parsed !== null) onChange(parsed);
            }}
            onBlur={commitText}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitText();
              onKeyDown?.(e);
            }}
          />
          <span className="inline-text">days</span>
        </>
      )}
    </span>
  );
};
