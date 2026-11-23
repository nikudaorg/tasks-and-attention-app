import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toTimestamp } from '../domain/index.ts';
import type { TaskView } from '../service/index.ts';
import { useActions } from './actions.tsx';
import { useClock } from './clock.tsx';
import { formatSlot, parseWhen, slotToText } from './when.ts';

/**
 * Schedules a task by typing: "15:00", "tomorrow 9:30 1h", "fri 14-15:30", "in 2h".
 * Saves on Enter or when you leave the field; clearing the text unschedules.
 */
export const WhenField = ({ id, view, focusNonce }: { id: string; view: TaskView; focusNonce: number }) => {
  const actions = useActions();
  const { now } = useClock();
  const schedule = view.task.schedule;
  const savedText = schedule === null ? '' : slotToText(new Date(schedule.start), schedule.minutes, now);
  const [text, setText] = useState(savedText);
  const input = useRef<HTMLInputElement>(null);

  // Follow saved changes (an undo, an agent's edit) unless the user is mid-edit.
  useEffect(() => {
    if (document.activeElement !== input.current) setText(savedText);
  }, [schedule?.start, schedule?.minutes]);
  useEffect(() => {
    if (focusNonce > 0) input.current?.select();
  }, [focusNonce]);

  const parsed = parseWhen(text, now);

  const commit = () => {
    switch (parsed.kind) {
      case 'empty':
        if (schedule !== null) actions.updateTask.mutate({ id: view.task.id, schedule: null });
        return;
      case 'invalid':
        setText(savedText);
        return;
      case 'valid': {
        const start = toTimestamp(parsed.start);
        if (schedule?.start === start && schedule.minutes === parsed.minutes) return;
        actions.updateTask.mutate({ id: view.task.id, schedule: { start, minutes: parsed.minutes } });
        setText(slotToText(parsed.start, parsed.minutes, now));
        return;
      }
    }
  };

  return (
    <span className="when-field">
      <input
        ref={input}
        id={id}
        className="text-input when-input"
        placeholder="e.g. 15:00, tomorrow 9:30 1h, fri 14-15:30"
        aria-invalid={parsed.kind === 'invalid'}
        aria-describedby={`${id}-hint`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
      />
      {schedule !== null && (
        <button
          type="button"
          className="icon-button"
          aria-label="Unschedule"
          title="Unschedule"
          onClick={() => {
            setText('');
            actions.updateTask.mutate({ id: view.task.id, schedule: null });
          }}
        >
          <X size={14} />
        </button>
      )}
      <span id={`${id}-hint`} className={`interval-hint${parsed.kind === 'invalid' ? ' is-invalid' : ''}`}>
        {parsed.kind === 'valid'
          ? formatSlot(parsed.start, parsed.minutes, now)
          : parsed.kind === 'invalid'
            ? parsed.reason
            : 'Not scheduled'}
      </span>
    </span>
  );
};
