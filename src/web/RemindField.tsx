import { Bell } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toTimestamp, type TaskId, type Timestamp } from '../domain/index.ts';
import { useActions } from './actions.tsx';
import { useClock } from './clock.tsx';
import { relativeDay } from './format.ts';
import { parseRemind, remindToText } from './remind.ts';
import { dayLabel } from './when.ts';

/** A short text field for when to be reminded: "2w", "fri", "28.11". Empty means no reminder. */
export const RemindInput = ({
  id,
  text,
  onText,
  focusNonce,
  onBlur,
  onKeyDown,
}: {
  id: string;
  text: string;
  onText: (text: string) => void;
  /** Focuses the field whenever this changes to a positive value. */
  focusNonce: number;
  onBlur?: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
}) => {
  const { now } = useClock();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusNonce > 0) input.current?.select();
  }, [focusNonce]);
  const parsed = parseRemind(text, now);
  return (
    <span className="remind-input">
      <input
        ref={input}
        id={id}
        className="text-input"
        aria-label="Remind me"
        aria-invalid={parsed.kind === 'invalid'}
        aria-describedby={`${id}-hint`}
        placeholder="2w, fri, 28.11"
        value={text}
        onChange={(e) => onText(e.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
      <span id={`${id}-hint`} className={`interval-hint${parsed.kind === 'invalid' ? ' is-invalid' : ''}`}>
        {parsed.kind === 'valid'
          ? `${dayLabel(parsed.at, now)} (${relativeDay(parsed.at.toISOString(), now)})`
          : parsed.kind === 'invalid'
            ? parsed.reason
            : 'no reminder'}
      </span>
    </span>
  );
};

/** Puts a task in Maybe, with a reminder or without one. */
export const RemindForm = ({
  taskId,
  submitLabel,
  focusNonce,
  onSubmitted,
  onCancel,
}: {
  taskId: TaskId;
  submitLabel: string;
  focusNonce: number;
  onSubmitted: () => void;
  onCancel: () => void;
}) => {
  const actions = useActions();
  const { now } = useClock();
  const [text, setText] = useState('');
  const parsed = parseRemind(text, now);
  const submit = () => {
    if (parsed.kind === 'invalid') return;
    actions.setMaybe.mutate({ id: taskId, remindAt: parsed.kind === 'valid' ? toTimestamp(parsed.at) : null });
    onSubmitted();
  };
  return (
    // A press in here edits the form; it must not start dragging the row around it.
    <span className="remind-form" onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}>
      <label className="inline-text" htmlFor={`remind-${taskId}`}>Remind me</label>
      <RemindInput
        id={`remind-${taskId}`}
        text={text}
        onText={setText}
        focusNonce={focusNonce}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit();
          if (e.key === 'Escape') onCancel();
        }}
      />
      <button type="button" className="mini-button teal" disabled={parsed.kind === 'invalid'} onClick={submit}>{submitLabel}</button>
      <button type="button" className="link-button" onClick={onCancel}>Cancel</button>
    </span>
  );
};

/** The reminder of a task already in Maybe. Saves on Enter or when you leave the field; clearing it removes the reminder. */
export const ReminderField = ({ taskId, remindAt, focusNonce }: { taskId: TaskId; remindAt: Timestamp | null; focusNonce: number }) => {
  const actions = useActions();
  const { now } = useClock();
  const savedText = remindAt === null ? '' : remindToText(new Date(remindAt));
  const [text, setText] = useState(savedText);
  useEffect(() => {
    setText(savedText);
  }, [savedText]);
  const commit = () => {
    const parsed = parseRemind(text, now);
    if (parsed.kind === 'invalid') setText(savedText);
    else if (text.trim() !== savedText) {
      actions.setMaybe.mutate({ id: taskId, remindAt: parsed.kind === 'valid' ? toTimestamp(parsed.at) : null });
    }
  };
  return (
    <>
      <Bell size={14} className="icon-maybe" />
      <RemindInput
        id={`remind-${taskId}`}
        text={text}
        onText={setText}
        focusNonce={focusNonce}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
      />
    </>
  );
};
