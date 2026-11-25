import { useEffect, useRef, useState, type RefObject } from 'react';
import { instantOf, type Moment, type TaskId } from '../domain/index.ts';
import { useActions } from './actions.tsx';
import { useClock } from './clock.tsx';
import { formatMoment, momentToText, MOMENT_PLACEHOLDER, parseMoment, relativeMoment } from './when.ts';
import { localZone } from './zone.ts';

export type TimeHint = { readonly kind: 'fine' | 'invalid'; readonly text: string };

/** The text field every time in the app is typed into. It says next to the field what it understood. */
export const TimeInput = ({
  id,
  label,
  text,
  hint,
  onText,
  focusNonce,
  onBlur,
  onKeyDown,
}: {
  id: string;
  label: string;
  text: string;
  hint: TimeHint;
  onText: (text: string) => void;
  /** Focuses the field whenever this changes to a positive value. */
  focusNonce: number;
  onBlur?: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
}) => {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusNonce > 0) input.current?.select();
  }, [focusNonce]);
  return (
    <span className="time-input">
      <input
        ref={input}
        id={id}
        className="text-input"
        aria-label={label}
        aria-invalid={hint.kind === 'invalid'}
        aria-describedby={`${id}-hint`}
        autoComplete="off"
        placeholder={MOMENT_PLACEHOLDER}
        title="A day, a day and time, or how far ahead: in 7 min, in 7h, in 7d, in 7m (months). A day means 8:00."
        value={text}
        onChange={(e) => onText(e.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
      <span id={`${id}-hint`} className={`time-hint${hint.kind === 'invalid' ? ' is-invalid' : ''}`}>
        {hint.text}
      </span>
    </span>
  );
};

/** "Fri, Nov 28 15:00 (in 3 days)"; a day says when on it. */
const describeMoment = (moment: Moment, now: Date): string => {
  const absolute = formatMoment(instantOf(moment, localZone), now);
  const relative = relativeMoment(moment, now);
  return absolute.toLowerCase().startsWith(relative.toLowerCase()) ? absolute : `${absolute} (${relative})`;
};

/** What the typed text means. `whenEmpty` is what leaving it empty means. */
export const momentHint = (text: string, now: Date, whenEmpty: TimeHint): TimeHint => {
  const parsed = parseMoment(text, now);
  switch (parsed.kind) {
    case 'empty':
      return whenEmpty;
    case 'invalid':
      return { kind: 'invalid', text: parsed.reason };
    case 'valid':
      return { kind: 'fine', text: describeMoment(parsed.moment, now) };
  }
};

export const NO_REMINDER: TimeHint = { kind: 'fine', text: 'no reminder' };
export const NEEDS_TIME: TimeHint = { kind: 'invalid', text: 'type when, e.g. in 1d' };

/** A saved moment. Saves on Enter or when you leave the field; text it can't read goes back to what was saved. */
export const MomentField = ({
  id,
  label,
  moment,
  whenEmpty,
  focusNonce,
  onSave,
}: {
  id: string;
  label: string;
  moment: Moment | null;
  whenEmpty: TimeHint;
  focusNonce: number;
  /** `null` is only passed when leaving the field empty is fine. */
  onSave: (moment: Moment | null) => void;
}) => {
  const { now } = useClock();
  const savedText = moment === null ? '' : momentToText(moment, now);
  const [text, setText] = useState(savedText);
  useEffect(() => {
    setText(savedText);
  }, [savedText]);
  const untouched = text.trim() === savedText;
  const commit = () => {
    if (untouched) return;
    const parsed = parseMoment(text, now);
    if (parsed.kind === 'valid') {
      setText(momentToText(parsed.moment, now));
      onSave(parsed.moment);
    } else if (parsed.kind === 'empty' && whenEmpty.kind === 'fine') onSave(null);
    else setText(savedText);
  };
  // A saved moment may be past by now, and is still not a mistake.
  const hint: TimeHint =
    untouched && moment !== null
      ? { kind: 'fine', text: describeMoment(moment, now) }
      : momentHint(text, now, whenEmpty);
  return (
    <TimeInput
      id={id}
      label={label}
      text={text}
      hint={hint}
      onText={setText}
      focusNonce={focusNonce}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
      }}
    />
  );
};

/** A form that is saved, if it can be, when you leave its editor by clicking elsewhere. */
export type PendingSave = RefObject<(() => void) | null>;

export const usePendingSave = (pending: PendingSave | null, save: () => void) => {
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => {
    if (pending === null) return;
    const run = () => latest.current();
    pending.current = run;
    return () => {
      if (pending.current === run) pending.current = null;
    };
  }, [pending]);
};

/** Puts a task in Maybe, with a reminder or without one. */
export const RemindForm = ({
  taskId,
  submitLabel,
  focusNonce,
  pending,
  onSubmitted,
  onCancel,
}: {
  taskId: TaskId;
  submitLabel: string;
  focusNonce: number;
  pending: PendingSave | null;
  onSubmitted: () => void;
  onCancel: () => void;
}) => {
  const actions = useActions();
  const { now } = useClock();
  const [text, setText] = useState('');
  const parsed = parseMoment(text, now);
  const submit = () => {
    if (parsed.kind === 'invalid') return;
    actions.setMaybe.mutate({ id: taskId, remindAt: parsed.kind === 'valid' ? parsed.moment : null });
    onSubmitted();
  };
  usePendingSave(pending, submit);
  return (
    // A press in here edits the form; it must not start dragging the row around it.
    <span className="remind-form" onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}>
      <label className="inline-text" htmlFor={`remind-${taskId}`}>Remind me</label>
      <TimeInput
        id={`remind-${taskId}`}
        label="Remind me"
        text={text}
        hint={momentHint(text, now, NO_REMINDER)}
        onText={setText}
        focusNonce={focusNonce}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit();
          if (e.key === 'Escape') {
            e.stopPropagation();
            onCancel();
          }
        }}
      />
      <button type="button" className="mini-button teal" disabled={parsed.kind === 'invalid'} onClick={submit}>{submitLabel}</button>
      <button type="button" className="link-button" onClick={onCancel}>Cancel</button>
    </span>
  );
};
