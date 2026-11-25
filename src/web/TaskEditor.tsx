import { Archive, Circle, CircleCheck, CircleEllipsis, Hourglass, Lightbulb, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_AGAIN,
  formatInterval,
  intervalLength,
  isSettled,
  type Interval,
  type ListId,
  type Moment,
  type TaskId,
  type TaskState,
} from '../domain/index.ts';
import type { TaskView } from '../service/index.ts';
import { useActions } from './actions.tsx';
import { AgainField, AgainInput, parseAgain } from './AgainField.tsx';
import { useClickOutside } from './clickOutside.ts';
import { useClock } from './clock.tsx';
import { dateTime, plural, relativeDay, shortDate } from './format.ts';
import type { Model } from './model.ts';
import { CheckButton, DoneThenButton, StarButton } from './TaskRow.tsx';
import { momentHint, MomentField, NEEDS_TIME, NO_REMINDER, RemindForm, TimeInput, usePendingSave, type PendingSave } from './MomentField.tsx';
import { WhenField } from './WhenField.tsx';
import { TaskPicker } from './TaskPicker.tsx';
import { parseMoment } from './when.ts';

/** When a waiting task first asks, unless another time is typed. */
export const DEFAULT_REMIND_TEXT = 'in 1d';

/** What the editor should put the cursor on when it opens, e.g. after a keyboard shortcut. */
export type EditorIntent = 'none' | 'title' | 'when' | 'waiting' | 'maybe' | 'blocker' | 'then' | 'list' | 'delete';

/** An intent plus a counter, so pressing the same shortcut twice still re-focuses. */
export type EditorFocus = { readonly intent: EditorIntent; readonly nonce: number };

/** Text that saves when you leave the field, as in Nirvana. */
const useDraft = (value: string, save: (next: string) => void) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  const commit = () => {
    if (draft !== value) save(draft);
  };
  return { draft, setDraft, commit, reset: () => setDraft(value) };
};

/** Marks a task as waiting: when it first asks, and how long until it asks again. */
const StartWaiting = ({
  taskId,
  focusNonce,
  pending,
  onCancel,
}: {
  taskId: TaskId;
  focusNonce: number;
  pending: PendingSave;
  onCancel: () => void;
}) => {
  const actions = useActions();
  const { now } = useClock();
  const [remindText, setRemindText] = useState(DEFAULT_REMIND_TEXT);
  const [againText, setAgainText] = useState(formatInterval(DEFAULT_AGAIN));
  const remind = parseMoment(remindText, now);
  const again = parseAgain(againText);
  const valid = remind.kind === 'valid' && again !== null;
  const submit = () => {
    if (valid) actions.setWaiting.mutate({ id: taskId, remindAt: remind.moment, again });
  };
  usePendingSave(pending, submit);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') submit();
    if (e.key === 'Escape') {
      e.stopPropagation();
      onCancel();
    }
  };
  return (
    <div className="waiting-box">
      <label className="field-label" htmlFor={`remind-${taskId}`}>Remind me</label>
      <div className="field-value">
        <TimeInput
          id={`remind-${taskId}`}
          label="Remind me"
          text={remindText}
          hint={momentHint(remindText, now, NEEDS_TIME)}
          onText={setRemindText}
          focusNonce={focusNonce}
          onKeyDown={onKeyDown}
        />
      </div>
      <label className="field-label" htmlFor={`again-${taskId}`}>Then again</label>
      <div className="field-value">
        <AgainInput id={`again-${taskId}`} text={againText} onText={setAgainText} onKeyDown={onKeyDown} />
        <button type="button" className="primary-button" disabled={!valid} onClick={submit}>Start waiting</button>
        <button type="button" className="link-button" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
};

/** The reminders of a task already waiting. Each field saves by itself. */
const WaitingFields = ({
  view,
  state,
  focusNonce,
}: {
  view: TaskView;
  state: Extract<TaskState, { kind: 'waiting' }>;
  focusNonce: number;
}) => {
  const actions = useActions();
  const { id } = view.task;
  const save = (next: { remindAt?: Moment; again?: Interval }) =>
    actions.setWaiting.mutate({ id, remindAt: next.remindAt ?? state.remindAt, again: next.again ?? state.again });
  const due = view.status.kind === 'waiting' && view.status.reviewDue;
  return (
    <div className={`waiting-box${due ? ' is-due' : ''}`}>
      <label className="field-label" htmlFor={`remind-${id}`}>Remind me</label>
      <div className="field-value">
        <MomentField
          id={`remind-${id}`}
          label="Remind me"
          moment={state.remindAt}
          whenEmpty={NEEDS_TIME}
          focusNonce={focusNonce}
          onSave={(remindAt) => remindAt !== null && save({ remindAt })}
        />
      </div>
      <label className="field-label" htmlFor={`again-${id}`}>Then again</label>
      <div className="field-value">
        <AgainField id={`again-${id}`} again={state.again} onSave={(again) => save({ again })} />
      </div>
      {due && (
        <>
          <span className="field-label">Still waiting?</span>
          <div className="field-value">
            <button type="button" className="mini-button amber" onClick={() => actions.markReviewed.mutate({ id })}>
              Yes, ask again in {intervalLength(state.again)}
            </button>
            <button type="button" className="mini-button" onClick={() => actions.reopenTask.mutate({ id })}>Not anymore</button>
          </div>
        </>
      )}
    </div>
  );
};

const TaskChip = ({
  view,
  tone,
  onOpen,
  onRemove,
}: {
  view: TaskView | undefined;
  tone: 'blocker' | 'blocking';
  onOpen: (id: TaskId) => void;
  onRemove?: () => void;
}) => (
  <span className={`chip${tone === 'blocking' ? ' blocking' : ''}${view !== undefined && isSettled(view.status.kind) ? ' is-done' : ''}`}>
    {view === undefined ? (
      <span className="chip-text">Deleted task</span>
    ) : (
      <button type="button" className="chip-text" onClick={() => onOpen(view.task.id)} title={view.task.title}>
        {view.task.title}
      </button>
    )}
    {onRemove !== undefined && (
      <button type="button" className="icon-button" aria-label="Remove blocker" onClick={onRemove}>
        <X size={12} />
      </button>
    )}
  </span>
);

export const TaskEditor = ({
  view,
  model,
  focus,
  onClose,
  onLeave,
  onDoneThen,
  onOpenTask,
}: {
  view: TaskView;
  model: Model;
  focus: EditorFocus;
  onClose: () => void;
  /** Closed with the mouse. */
  onLeave: () => void;
  onDoneThen: (view: TaskView) => void;
  onOpenTask: (id: TaskId) => void;
}) => {
  const actions = useActions();
  const { task, status } = view;
  const card = useRef<HTMLDivElement>(null);
  const title = useDraft(task.title, (t) => {
    if (t.trim() === '') title.reset();
    else actions.updateTask.mutate({ id: task.id, title: t });
  });
  const notes = useDraft(task.notes, (n) => actions.updateTask.mutate({ id: task.id, notes: n }));
  /** A state being entered that asks for a reminder first. */
  const [entering, setEntering] = useState<'none' | 'waiting' | 'maybe'>('none');
  const pending: PendingSave = useRef(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [nextStep, setNextStep] = useState('');

  useEffect(() => {
    setEntering('none');
  }, [task.state]);
  useEffect(() => {
    card.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, []);

  // Leaving saves everything: fields as they lose the focus, and a state being entered here.
  const leave = () => {
    pending.current?.();
    onLeave();
  };
  useClickOutside(true, (target) => card.current?.contains(target) === true, leave);

  const titleInput = useRef<HTMLTextAreaElement>(null);
  const listSelect = useRef<HTMLSelectElement>(null);
  const nextStepInput = useRef<HTMLInputElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const [pickerNonce, setPickerNonce] = useState(0);
  const [waitingNonce, setWaitingNonce] = useState(0);
  const [maybeNonce, setMaybeNonce] = useState(0);
  const [whenNonce, setWhenNonce] = useState(0);
  useEffect(() => {
    switch (focus.intent) {
      case 'none':
        return;
      case 'title':
        titleInput.current?.select();
        return;
      case 'when':
        setWhenNonce(focus.nonce);
        return;
      case 'waiting':
        setEntering('waiting');
        setWaitingNonce(focus.nonce);
        return;
      case 'maybe':
        setEntering('maybe');
        setMaybeNonce(focus.nonce);
        return;
      case 'blocker':
        setPickerNonce(focus.nonce);
        return;
      case 'then':
        nextStepInput.current?.focus();
        return;
      case 'list':
        listSelect.current?.focus();
        return;
      case 'delete':
        setConfirmDelete(true);
        return;
    }
  }, [focus.intent, focus.nonce]);
  useEffect(() => {
    if (confirmDelete) deleteButton.current?.focus();
  }, [confirmDelete]);

  const excluded = useMemo(() => new Set<TaskId>([task.id, ...task.blockedBy]), [task.id, task.blockedBy]);
  const offered = status.kind === 'maybe' && status.reminderDue;
  const stateChoice = entering === 'none' ? task.state.kind : entering;

  const setBlockers = (blockedBy: readonly TaskId[]) => actions.updateTask.mutate({ id: task.id, blockedBy: [...blockedBy] });

  const addStep = () => {
    if (nextStep.trim() === '') return;
    actions.addNextStep.mutate({ afterId: task.id, title: nextStep.trim() });
    setNextStep('');
  };

  return (
    <li className="editor-item" data-task-id={task.id}>
      <div
        className="editor"
        ref={card}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            onClose();
          }
        }}
      >
        <div className="editor-top">
          <CheckButton view={view} />
          <DoneThenButton view={view} onDoneThen={onDoneThen} />
          <StarButton view={view} />
          <span className="editor-title-field" data-value={title.draft}>
            <textarea
              ref={titleInput}
              className="editor-title"
              aria-label="Title"
              rows={1}
              value={title.draft}
              onChange={(e) => title.setDraft(e.target.value.replace(/\s*\n\s*/g, ' '))}
              onBlur={title.commit}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                // Ctrl/⌘+Enter goes on to the save-and-close shortcut, which skips prevented events.
                if (!e.ctrlKey && !e.metaKey) e.preventDefault();
                e.currentTarget.blur();
              }}
            />
          </span>
          <button type="button" className="icon-button" aria-label="Close" title="Close (Esc)" onClick={leave}>
            <X size={16} />
          </button>
        </div>
        <textarea
          className="editor-notes"
          aria-label="Notes"
          placeholder="Notes"
          rows={1}
          value={notes.draft}
          onChange={(e) => notes.setDraft(e.target.value)}
          onBlur={notes.commit}
        />

        <div className="fields">
          <span className="field-label">State</span>
          <div className="field-value">
            <div className="segmented" role="group" aria-label="State">
              <button
                type="button"
                aria-pressed={stateChoice === 'open'}
                onClick={() => {
                  setEntering('none');
                  if (task.state.kind !== 'open') actions.reopenTask.mutate({ id: task.id });
                }}
              >
                <Circle size={13} className="icon-next" /> Open
              </button>
              <button
                type="button"
                aria-pressed={stateChoice === 'later'}
                onClick={() => {
                  setEntering('none');
                  if (task.state.kind !== 'later') actions.setLater.mutate({ id: task.id });
                }}
              >
                <CircleEllipsis size={13} className="icon-later" /> Later
              </button>
              <button
                type="button"
                aria-pressed={stateChoice === 'waiting'}
                onClick={() => {
                  setEntering('waiting');
                  setWaitingNonce((n) => n + 1);
                }}
              >
                <Hourglass size={13} className="icon-waiting" /> Waiting
              </button>
              <button
                type="button"
                aria-pressed={stateChoice === 'maybe'}
                onClick={() => {
                  setEntering('maybe');
                  setMaybeNonce((n) => n + 1);
                }}
              >
                <Lightbulb size={13} className="icon-maybe" /> Maybe
              </button>
              <button
                type="button"
                aria-pressed={stateChoice === 'done'}
                onClick={() => {
                  setEntering('none');
                  if (task.state.kind !== 'done') actions.completeTask.mutate({ id: task.id });
                }}
              >
                <CircleCheck size={13} className="icon-done" /> Done
              </button>
              <button
                type="button"
                aria-pressed={stateChoice === 'archived'}
                onClick={() => {
                  setEntering('none');
                  if (task.state.kind !== 'archived') actions.archiveTask.mutate({ id: task.id });
                }}
              >
                <Archive size={13} className="icon-archive" /> Archived
              </button>
            </div>
            {status.kind === 'blocked' && <span className="pill blocked">Blocked by {plural(status.by.length, 'unfinished task')}</span>}
            {status.kind === 'scheduled' && <span className="pill sched">In Scheduled until a day before</span>}
          </div>

          <label className="field-label" htmlFor={`when-${task.id}`}>When</label>
          <div className="field-value">
            <WhenField id={`when-${task.id}`} view={view} focusNonce={whenNonce} />
          </div>

          {stateChoice === 'waiting' &&
            (task.state.kind === 'waiting' ? (
              <WaitingFields view={view} state={task.state} focusNonce={waitingNonce} />
            ) : (
              <StartWaiting taskId={task.id} focusNonce={waitingNonce} pending={pending} onCancel={() => setEntering('none')} />
            ))}

          {stateChoice === 'maybe' && (
            <div className="maybe-box">
              {task.state.kind === 'maybe' && !offered ? (
                <>
                  <label className="field-label" htmlFor={`remind-${task.id}`}>Remind me</label>
                  <div className="field-value">
                    <MomentField
                      id={`remind-${task.id}`}
                      label="Remind me"
                      moment={task.state.remindAt}
                      whenEmpty={NO_REMINDER}
                      focusNonce={maybeNonce}
                      onSave={(remindAt) => actions.setMaybe.mutate({ id: task.id, remindAt })}
                    />
                  </div>
                </>
              ) : (
                <RemindForm
                  taskId={task.id}
                  submitLabel={offered ? 'Back to Maybe' : 'Move to Maybe'}
                  focusNonce={maybeNonce}
                  pending={entering === 'maybe' ? pending : null}
                  onSubmitted={() => {}}
                  onCancel={() => setEntering('none')}
                />
              )}
            </div>
          )}

          <label className="field-label" htmlFor={`list-${task.id}`}>List</label>
          <div className="field-value">
            <select
              ref={listSelect}
              id={`list-${task.id}`}
              className="select"
              value={task.listId ?? ''}
              onChange={(e) =>
                actions.updateTask.mutate({ id: task.id, listId: e.target.value === '' ? null : (e.target.value as ListId) })
              }
            >
              <option value="">No list</option>
              {model.lists.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
          </div>

          <span className="field-label">Blocked by</span>
          <div className="field-value">
            {task.blockedBy.map((id) => (
              <TaskChip
                key={id}
                view={model.byId.get(id)}
                tone="blocker"
                onOpen={onOpenTask}
                onRemove={() => setBlockers(task.blockedBy.filter((b) => b !== id))}
              />
            ))}
            <TaskPicker
              model={model}
              exclude={excluded}
              label="Add blocker"
              openNonce={pickerNonce}
              onPick={(id) => setBlockers([...task.blockedBy, id])}
            />
          </div>

          {view.blocks.length > 0 && (
            <>
              <span className="field-label">Blocks</span>
              <div className="field-value">
                {view.blocks.map((id) => (
                  <TaskChip key={id} view={model.byId.get(id)} tone="blocking" onOpen={onOpenTask} />
                ))}
              </div>
            </>
          )}

          <label className="field-label" htmlFor={`next-${task.id}`}>Then</label>
          <div className="field-value">
            <input
              ref={nextStepInput}
              id={`next-${task.id}`}
              className="text-input wide"
              placeholder="Add a next step that waits for this task…"
              value={nextStep}
              onChange={(e) => setNextStep(e.target.value)}
              onBlur={addStep}
              onKeyDown={(e) => {
                if (e.key === 'Enter') addStep();
              }}
            />
          </div>
        </div>

        <div className="editor-foot">
          <span className="num" title={dateTime(task.createdAt)}>Created {shortDate(task.createdAt)}</span>
          <span className="num" title={dateTime(task.updatedAt)}>Edited {relativeDay(task.updatedAt)}</span>
          <span className="spacer" />
          {confirmDelete ? (
            <>
              <span>Delete this task?</span>
              <button ref={deleteButton} type="button" className="danger-button" onClick={() => actions.deleteTask.mutate({ id: task.id })}>
                Delete
              </button>
              <button type="button" className="link-button" onClick={() => setConfirmDelete(false)}>Cancel</button>
            </>
          ) : (
            <button type="button" className="link-button danger" onClick={() => setConfirmDelete(true)}>
              <Trash2 size={13} /> Delete
            </button>
          )}
        </div>
      </div>
    </li>
  );
};
