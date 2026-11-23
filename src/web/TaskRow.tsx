import { CalendarClock, Check, Hourglass, Link2, StickyNote, Star } from 'lucide-react';
import { scheduleEnd, scheduleState } from '../domain/index.ts';
import { useClock } from './clock.tsx';
import { dayLabel, formatSlot, humanMinutes, minutesBetween } from './when.ts';
import type { TaskView } from '../service/index.ts';
import { useActions } from './actions.tsx';
import { relativeDay, shortDate } from './format.ts';
import type { Model } from './model.ts';
import { hint } from './shortcuts.ts';

export const CheckButton = ({ view }: { view: TaskView }) => {
  const actions = useActions();
  const done = view.status.kind === 'done';
  return (
    <button
      type="button"
      className={`check${done ? ' checked' : ''}`}
      aria-label={done ? `Reopen “${view.task.title}”` : `Complete “${view.task.title}”`}
      title={`${done ? 'Reopen' : 'Complete'} (${hint('complete')})`}
      onClick={() => (done ? actions.reopenTask : actions.completeTask).mutate({ id: view.task.id })}
    >
      <Check size={12} strokeWidth={3} />
    </button>
  );
};

export const StarButton = ({ view }: { view: TaskView }) => {
  const actions = useActions();
  const on = view.task.focused;
  return (
    <button
      type="button"
      className={`star${on ? ' on' : ''}`}
      aria-pressed={on}
      aria-label={on ? 'Remove from Focus' : 'Add to Focus'}
      title={`${on ? 'Remove from Focus' : 'Add to Focus'} (${hint('star')})`}
      onClick={() => actions.updateTask.mutate({ id: view.task.id, focused: !on })}
    >
      <Star size={16} strokeWidth={2} />
    </button>
  );
};

export const ListPill = ({ listId, model }: { listId: TaskView['task']['listId']; model: Model }) => {
  const list = listId === null ? undefined : model.listsById.get(listId);
  if (list === undefined) return null;
  return (
    <a className={`pill list-pill c-${list.color}`} href={`#/list/${list.id}`} title={`Open list ${list.name}`}>
      <span className="list-dot" />
      {list.name}
    </a>
  );
};

export const StatusPill = ({ view, model }: { view: TaskView; model: Model }) => {
  const { status, task } = view;
  switch (status.kind) {
    case 'next':
      return null;
    case 'waiting': {
      if (task.state.kind !== 'waiting') return null;
      return status.reviewDue ? (
        <span className="pill due" title={`Waiting for ${task.state.waitingFor}`}>
          <Hourglass size={12} /> Review due · {task.state.waitingFor}
        </span>
      ) : (
        <span className="pill waiting" title={`Next review ${shortDate(task.state.nextReviewAt)}`}>
          <Hourglass size={12} /> {task.state.waitingFor} · review {relativeDay(task.state.nextReviewAt)}
        </span>
      );
    }
    case 'blocked': {
      const [first, ...rest] = status.by.map((id) => model.byId.get(id)?.task.title ?? 'a deleted task');
      return (
        <span className="pill blocked" title={`Blocked by: ${[first, ...rest].join(', ')}`}>
          <Link2 size={12} /> After {first}
          {rest.length > 0 ? ` +${rest.length}` : ''}
        </span>
      );
    }
    case 'done':
      return task.state.kind === 'done' ? <span className="pill done-at num">Done {shortDate(task.state.completedAt)}</span> : null;
  }
};

/** When the task is planned: running now, coming up, or missed. Hidden once the task is done. */
export const SchedulePill = ({ view }: { view: TaskView }) => {
  const { now, view: clock } = useClock();
  const schedule = view.task.schedule;
  if (schedule === null || view.status.kind === 'done') return null;
  const start = new Date(schedule.start);
  const label = formatSlot(start, schedule.minutes, now).replace(/^Today /, '');
  switch (scheduleState(schedule, clock.now)) {
    case 'now': {
      const left = Math.max(minutesBetween(now, new Date(scheduleEnd(schedule))), 0);
      return (
        <span className="pill sched-now" title={label}>
          <span className="live-dot small" aria-hidden="true" /> Now · {humanMinutes(left)} left
        </span>
      );
    }
    case 'upcoming': {
      const until = minutesBetween(now, start);
      return (
        <span className="pill sched" title={formatSlot(start, schedule.minutes, now)}>
          <CalendarClock size={12} /> {label}
          {until <= 120 ? ` · in ${humanMinutes(Math.max(until, 1))}` : ''}
        </span>
      );
    }
    case 'over':
      return (
        <span className="pill sched-missed" title={`Missed: ${formatSlot(start, schedule.minutes, now)}`}>
          <CalendarClock size={12} /> Missed · {dayLabel(start, now).replace(/^Today$/, 'today')} {start.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
        </span>
      );
  }
};

export const TaskRow = ({
  view,
  model,
  selected,
  showList,
  onOpen,
}: {
  view: TaskView;
  model: Model;
  selected: boolean;
  showList: boolean;
  onOpen: () => void;
}) => {
  const actions = useActions();
  const { view: clock } = useClock();
  const { task, status } = view;
  const due = status.kind === 'waiting' && status.reviewDue;
  return (
    <li
      className={`row is-${status.kind}${selected ? ' is-selected' : ''}${
        task.schedule !== null && status.kind !== 'done' && scheduleState(task.schedule, clock.now) === 'now' ? ' is-now' : ''
      }`} data-task-id={task.id} aria-current={selected ? 'true' : undefined}>
      <CheckButton view={view} />
      <StarButton view={view} />
      <div className="row-body">
        <button type="button" className="title" onClick={onOpen} aria-expanded={false}>
          {task.title}
        </button>
        <span className="meta">
          {task.notes.trim() !== '' && (
            <span className="notes-mark" title="Has notes">
              <StickyNote size={14} />
            </span>
          )}
          <SchedulePill view={view} />
          <StatusPill view={view} model={model} />
          {showList && <ListPill listId={task.listId} model={model} />}
          {due && (
            <span className="row-actions">
              <button type="button" className="mini-button amber" title={`Review again later (${hint('reviewed')})`} onClick={() => actions.markReviewed.mutate({ id: task.id })}>
                Still waiting
              </button>
              <button type="button" className="mini-button" onClick={() => actions.reopenTask.mutate({ id: task.id })}>
                Not anymore
              </button>
            </span>
          )}
        </span>
      </div>
    </li>
  );
};
