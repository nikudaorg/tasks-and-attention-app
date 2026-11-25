import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { TaskView } from '../service/index.ts';
import { useActions } from './actions.tsx';
import { useClock } from './clock.tsx';
import { TimeInput, type TimeHint } from './MomentField.tsx';
import { formatSchedule, parseWhen, scheduleToText } from './when.ts';

/**
 * Schedules a task by typing: "fri", "15:00", "tomorrow 9:30 1h", "in 2h".
 * Saves on Enter or when you leave the field; clearing the text unschedules.
 */
export const WhenField = ({ id, view, focusNonce }: { id: string; view: TaskView; focusNonce: number }) => {
  const actions = useActions();
  const { now } = useClock();
  const schedule = view.task.schedule;
  const savedText = schedule === null ? '' : scheduleToText(schedule, now);
  const [text, setText] = useState(savedText);
  useEffect(() => {
    setText(savedText);
  }, [savedText]);

  const untouched = text.trim() === savedText;
  const parsed = parseWhen(text, now);

  const commit = () => {
    if (untouched) return;
    if (parsed.kind === 'invalid') return setText(savedText);
    const next = parsed.kind === 'valid' ? parsed.schedule : null;
    const nextText = next === null ? '' : scheduleToText(next, now);
    setText(nextText);
    if (nextText !== savedText) actions.updateTask.mutate({ id: view.task.id, schedule: next });
  };

  const hint = (): TimeHint => {
    // A saved time may be past by now, and is still not a mistake.
    if (untouched) return { kind: 'fine', text: schedule === null ? 'not scheduled' : formatSchedule(schedule, now) };
    switch (parsed.kind) {
      case 'empty':
        return { kind: 'fine', text: 'not scheduled' };
      case 'invalid':
        return { kind: 'invalid', text: parsed.reason };
      case 'valid':
        return { kind: 'fine', text: formatSchedule(parsed.schedule, now) };
    }
  };

  return (
    <span className="when-field">
      <TimeInput
        id={id}
        label="When"
        text={text}
        hint={hint()}
        onText={setText}
        focusNonce={focusNonce}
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
          onClick={() => actions.updateTask.mutate({ id: view.task.id, schedule: null })}
        >
          <X size={14} />
        </button>
      )}
    </span>
  );
};
