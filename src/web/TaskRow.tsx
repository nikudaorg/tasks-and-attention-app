import { Bell, CalendarClock, Check, CircleQuestionMark, CornerDownRight, Hourglass, Link2, StickyNote, Star, Unlink2 } from 'lucide-react';
import { useState } from 'react';
import { describeInterval, intervalLength, isActive, isSettled, scheduleEnd, type TaskId } from '../domain/index.ts';
import { useClock } from './clock.tsx';
import { formatMoment, formatSchedule, humanMinutes, minutesBetween, relativeMoment } from './when.ts';
import { localZone } from './zone.ts';
import type { TaskView } from '../service/index.ts';
import { useActions } from './actions.tsx';
import { shortDate } from './format.ts';
import { slotState, type Model } from './model.ts';
import { useTaskDrag } from './dragging.tsx';
import { RemindForm } from './MomentField.tsx';
import { hint } from './shortcuts.ts';
import { useIsUnblocked } from './unblocked.ts';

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

/** Finishes the task and opens a new one that follows it. */
export const DoneThenButton = ({ view, onDoneThen }: { view: TaskView; onDoneThen: (view: TaskView) => void }) => {
  const actions = useActions();
  if (isSettled(view.status.kind)) return null;
  return (
    <button
      type="button"
      className="done-then"
      aria-label={`Complete “${view.task.title}” and add the next task`}
      title={`Done, then add the next task (${hint('doneThen')})`}
      disabled={actions.completeThenAdd.isPending}
      onClick={() => onDoneThen(view)}
    >
      <CornerDownRight size={15} strokeWidth={2.2} />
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

export const StatusPill = ({ view, model }: { view: TaskView; model: Model }) => {
  const { status, task } = view;
  const unblocked = useIsUnblocked(task.id);
  const { now } = useClock();
  switch (status.kind) {
    case 'next':
      return unblocked ? (
        <span className="pill unblocked" title="What it was waiting for is done">
          <Unlink2 size={12} /> Unblocked
        </span>
      ) : null;
    case 'later':
    // The time itself is in SchedulePill.
    case 'scheduled':
      return null;
    case 'waiting': {
      if (task.state.kind !== 'waiting') return null;
      return status.reviewDue ? (
        <span className="pill due" title={`Asks ${describeInterval(task.state.again)}`}>
          <Hourglass size={12} /> Still waiting?
        </span>
      ) : (
        <span className="pill waiting" title={`Reminder ${formatMoment(task.state.remindAt, now)}, then ${describeInterval(task.state.again)}`}>
          <Hourglass size={12} /> {relativeMoment(task.state.remindAt, now)}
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
    case 'maybe': {
      if (task.state.kind !== 'maybe' || task.state.remindAt === null) return null;
      return status.reminderDue ? (
        <span className="pill remind-ask" title={`You asked to be reminded: ${formatMoment(task.state.remindAt, now)}`}>
          <Bell size={12} /> Want to do this now?
        </span>
      ) : (
        <span className="pill maybe" title={`Reminder ${formatMoment(task.state.remindAt, now)}`}>
          <Bell size={12} /> {relativeMoment(task.state.remindAt, now)}
        </span>
      );
    }
    case 'archived':
      return task.state.kind === 'archived' ? <span className="pill done-at num">Archived {shortDate(task.state.archivedAt)}</span> : null;
    case 'done':
      return task.state.kind === 'done' ? <span className="pill done-at num">Done {shortDate(task.state.completedAt)}</span> : null;
  }
};

/** When the task is planned: running now, some time today, coming up, or past (asks whether it was done). Hidden once the task is done. */
export const SchedulePill = ({ view }: { view: TaskView }) => {
  const { now, view: clock } = useClock();
  const schedule = view.task.schedule;
  if (schedule === null || !isActive(view.status)) return null;
  const full = formatSchedule(schedule, now);
  const label = full.replace(/^Today /, '');
  switch (slotState(view, clock.now)) {
    case null:
      return null;
    case 'now': {
      const left = Math.max(minutesBetween(now, new Date(scheduleEnd(schedule, localZone))), 0);
      return (
        <span className="pill sched-now" title={label}>
          <span className="live-dot small" aria-hidden="true" /> Now · {humanMinutes(left)} left
        </span>
      );
    }
    case 'today':
      return (
        <span className="pill sched" title="Any time today">
          <CalendarClock size={12} /> Today
        </span>
      );
    case 'upcoming': {
      const until = minutesBetween(now, new Date(schedule.start));
      return (
        <span className="pill sched" title={full}>
          <CalendarClock size={12} /> {label}
          {'minutes' in schedule && until <= 120 ? ` · in ${humanMinutes(Math.max(until, 1))}` : ''}
        </span>
      );
    }
    case 'over':
      return (
        <span className="pill sched-ask" title={`Planned for ${full}`}>
          <CircleQuestionMark size={12} /> Did you do it? · {formatMoment(schedule.start, now).replace(/^Today/, 'today')}
        </span>
      );
  }
};

/** Answers to a reminder: make it a plan, put it back (with or without a new reminder), or give it up. */
const ReminderActions = ({ id }: { id: TaskId }) => {
  const actions = useActions();
  const [postponing, setPostponing] = useState(false);
  if (postponing) {
    return <RemindForm taskId={id} submitLabel="Back to Maybe" focusNonce={1} pending={null} onSubmitted={() => setPostponing(false)} onCancel={() => setPostponing(false)} />;
  }
  return (
    <span className="row-actions">
      <button type="button" className="mini-button teal" title={`Put it in Next (${hint('putInNext')})`} onClick={() => actions.reopenTask.mutate({ id })}>
        Do it
      </button>
      <button type="button" className="mini-button" title={`Back to Maybe (${hint('maybe')})`} onClick={() => setPostponing(true)}>
        Back to Maybe
      </button>
      <button type="button" className="mini-button" title={`Decide against it (${hint('archive')})`} onClick={() => actions.archiveTask.mutate({ id })}>
        Archive
      </button>
    </span>
  );
};

export const TaskRow = ({
  view,
  model,
  selected,
  onOpen,
  onDoneThen,
  onReschedule,
}: {
  view: TaskView;
  model: Model;
  selected: boolean;
  onOpen: () => void;
  onDoneThen: (view: TaskView) => void;
  onReschedule: (id: TaskId) => void;
}) => {
  const actions = useActions();
  const { view: clock } = useClock();
  const { task, status } = view;
  const due = status.kind === 'waiting' && status.reviewDue;
  const offered = status.kind === 'maybe' && status.reminderDue;
  const drag = useTaskDrag(view);
  const slot = isActive(status) ? slotState(view, clock.now) : null;
  return (
    <li
      ref={drag.ref}
      {...drag.listeners}
      className={`row${drag.isDragging ? ' is-dragging' : ''} is-${status.kind}${selected ? ' is-selected' : ''}${
        slot === 'now' ? ' is-now' : ''
      }`} data-task-id={task.id} aria-current={selected ? 'true' : undefined}>
      <CheckButton view={view} />
      {/* Finished rows keep the gap, so titles line up with the rows above. */}
      {isSettled(status.kind) ? <span className="done-then" aria-hidden="true" /> : <DoneThenButton view={view} onDoneThen={onDoneThen} />}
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
          {slot === 'over' && (
            <span className="row-actions">
              <button type="button" className="mini-button" title={`Yes, mark it done (${hint('complete')})`} onClick={() => actions.completeTask.mutate({ id: task.id })}>
                Yes
              </button>
              <button type="button" className="mini-button" title={`Not yet: pick another time (${hint('schedule')})`} onClick={() => onReschedule(task.id)}>
                Not yet
              </button>
            </span>
          )}
          <StatusPill view={view} model={model} />
          {offered && <ReminderActions id={task.id} />}
          {due && task.state.kind === 'waiting' && (
            <span className="row-actions">
              <button
                type="button"
                className="mini-button amber"
                title={`Yes, ask again in ${intervalLength(task.state.again)} (${hint('reviewed')})`}
                onClick={() => actions.markReviewed.mutate({ id: task.id })}
              >
                Yes
              </button>
              <button type="button" className="mini-button" title="Put it in Next" onClick={() => actions.reopenTask.mutate({ id: task.id })}>
                Not anymore
              </button>
            </span>
          )}
        </span>
      </div>
    </li>
  );
};
