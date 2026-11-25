import { CalendarClock } from 'lucide-react';
import { isActive, scheduleEnd } from '../domain/index.ts';
import type { TaskView } from '../service/index.ts';
import { useClock } from './clock.tsx';
import { byScheduleStart, slotState, type Model } from './model.ts';
import { useTaskDrag } from './dragging.tsx';
import { CheckButton, DoneThenButton, StatusPill } from './TaskRow.tsx';
import { formatSchedule, humanMinutes, minutesBetween, slotTimes } from './when.ts';
import { localZone } from './zone.ts';

/** A task whose time slot is running right now: the one thing the home page puts first. */
export const NowCard = ({
  view,
  model,
  selected,
  onOpen,
  onDoneThen,
}: {
  view: TaskView;
  model: Model;
  selected: boolean;
  onOpen: () => void;
  onDoneThen: (view: TaskView) => void;
}) => {
  const { now } = useClock();
  const drag = useTaskDrag(view);
  const schedule = view.task.schedule;
  if (schedule === null || !('minutes' in schedule)) return null;
  const start = new Date(schedule.start);
  const end = new Date(scheduleEnd(schedule, localZone));
  const left = Math.max(minutesBetween(now, end), 0);
  const elapsed = Math.min(Math.max((now.getTime() - start.getTime()) / (end.getTime() - start.getTime()), 0), 1);

  return (
    <li
      ref={drag.ref}
      {...drag.listeners}
      className={`now-card${selected ? ' is-selected' : ''}${drag.isDragging ? ' is-dragging' : ''}`}
      data-task-id={view.task.id}
    >
      <div className="now-top">
        <span className="live-dot" aria-hidden="true" />
        <span className="now-label">Now</span>
        <span className="now-time num">
          {slotTimes(start, schedule.minutes)} · {left === 0 ? 'ending' : `${humanMinutes(left)} left`}
        </span>
        <span className="now-meta">
          <StatusPill view={view} model={model} />
        </span>
      </div>
      <div className="now-main">
        <CheckButton view={view} />
        <DoneThenButton view={view} onDoneThen={onDoneThen} />
        <button type="button" className="now-title" onClick={onOpen}>
          {view.task.title}
        </button>
      </div>
      {view.task.notes.trim() !== '' && <p className="now-notes">{view.task.notes.trim().split('\n')[0]}</p>}
      <div
        className="now-progress"
        role="progressbar"
        aria-label="Time slot elapsed"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(elapsed * 100)}
      >
        <span style={{ width: `${elapsed * 100}%` }} />
      </div>
    </li>
  );
};

/** Shown on Focus when no slot is running: says so, and what comes next. */
export const NothingNow = ({ model }: { model: Model }) => {
  const { now, view: clock } = useClock();
  const upcoming = model.views
    .filter((v) => isActive(v.status) && slotState(v, clock.now) === 'upcoming')
    .sort(byScheduleStart)[0];
  const schedule = upcoming?.task.schedule ?? null;
  const until = schedule !== null && 'minutes' in schedule ? Math.max(minutesBetween(now, new Date(schedule.start)), 1) : null;
  return (
    <div className="nothing-now">
      <span className="idle-dot" aria-hidden="true" />
      <span className="nothing-now-label">Nothing scheduled right now.</span>
      {upcoming !== undefined && schedule !== null ? (
        <span className="nothing-now-next">
          <CalendarClock size={13} />
          Up next: <strong>{upcoming.task.title}</strong>
          <span className="num">
            {formatSchedule(schedule, now)}
            {until !== null && until < 24 * 60 && `, in ${humanMinutes(until)}`}
          </span>
        </span>
      ) : (
        <span className="nothing-now-next">Add “@ 15:00” to a task to schedule it.</span>
      )}
    </div>
  );
};
