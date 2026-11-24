import { Archive, Circle, CircleCheck, Hourglass, Lightbulb, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isSettled, type ListId, type TaskId } from '../domain/index.ts';
import type { TaskView } from '../service/index.ts';
import { useActions } from './actions.tsx';
import { dateTime, plural, relativeDay, shortDate } from './format.ts';
import type { Model } from './model.ts';
import { CheckButton, DoneThenButton, StarButton } from './TaskRow.tsx';
import { intervalLength } from './interval.ts';
import { ReviewEvery } from './ReviewEvery.tsx';
import { ReminderField, RemindForm } from './RemindField.tsx';
import { WhenField } from './WhenField.tsx';
import { TaskPicker } from './TaskPicker.tsx';

export const DEFAULT_REVIEW_DAYS = 7;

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

const WaitingFields = ({ view, onCancel, focusNonce }: { view: TaskView; onCancel: () => void; focusNonce: number }) => {
  const actions = useActions();
  const current = view.task.state.kind === 'waiting' ? view.task.state : null;
  const [waitingFor, setWaitingFor] = useState(current?.waitingFor ?? '');
  const [days, setDays] = useState(current?.reviewEveryDays ?? DEFAULT_REVIEW_DAYS);
  const [daysValid, setDaysValid] = useState(true);
  const valid = waitingFor.trim() !== '' && daysValid;

  const save = (reviewEveryDays: number = days) => {
    const changed = current === null || current.waitingFor !== waitingFor.trim() || current.reviewEveryDays !== reviewEveryDays;
    if (valid && changed) actions.setWaiting.mutate({ id: view.task.id, waitingFor: waitingFor.trim(), reviewEveryDays });
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') save();
  };

  const due = view.status.kind === 'waiting' && view.status.reviewDue;
  const waitingInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusNonce > 0) waitingInput.current?.select();
  }, [focusNonce]);

  return (
    <div className={`waiting-box${due ? ' is-due' : ''}`}>
      <label className="field-label" htmlFor={`wf-${view.task.id}`}>Waiting for</label>
      <div className="field-value">
        <input
          ref={waitingInput}
          id={`wf-${view.task.id}`}
          autoFocus={current === null}
          className="text-input wide"
          placeholder="Who or what? e.g. Reply from Anna"
          value={waitingFor}
          onChange={(e) => setWaitingFor(e.target.value)}
          onKeyDown={onKey}
          onBlur={current === null ? undefined : () => save()}
        />
      </div>
      <label className="field-label" htmlFor={`rd-${view.task.id}`}>Review</label>
      <div className="field-value">
        <ReviewEvery
          id={`rd-${view.task.id}`}
          days={days}
          commit={current === null ? 'onEveryChange' : 'onBlur'}
          {...(current === null ? { onKeyDown: onKey } : {})}
          onChange={(input) => {
            setDaysValid(input.kind === 'valid');
            if (input.kind === 'invalid') return;
            setDays(input.days);
            if (current !== null) save(input.days);
          }}
        />
        {current === null ? (
          <>
            <button type="button" className="primary-button" disabled={!valid} onClick={() => save()}>
              Start waiting
            </button>
            <button type="button" className="link-button" onClick={onCancel}>Cancel</button>
          </>
        ) : (
          <span className="inline-text num">
            next review {relativeDay(current.nextReviewAt)} ({shortDate(current.nextReviewAt)})
          </span>
        )}
      </div>
      {current !== null && (
        <>
          <span className="field-label">Check in</span>
          <div className="field-value">
            <button type="button" className="mini-button amber" onClick={() => actions.markReviewed.mutate({ id: view.task.id })}>
              Still waiting, ask again in {intervalLength(current.reviewEveryDays)}
            </button>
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
  onDoneThen,
  onOpenTask,
}: {
  view: TaskView;
  model: Model;
  focus: EditorFocus;
  onClose: () => void;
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
  /** A state being entered that needs an answer first: who it waits for, or when to be reminded. */
  const [entering, setEntering] = useState<'none' | 'waiting' | 'maybe'>('none');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [nextStep, setNextStep] = useState('');

  useEffect(() => {
    setEntering('none');
  }, [task.state]);
  useEffect(() => {
    card.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, []);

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

  return (
    <li className="editor-item" data-task-id={task.id}>
      <div
        className="editor"
        ref={card}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            title.commit();
            notes.commit();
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
          <button type="button" className="icon-button" aria-label="Close" title="Close (Esc)" onClick={onClose}>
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
              <button type="button" aria-pressed={stateChoice === 'waiting'} onClick={() => setEntering('waiting')}>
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

          {stateChoice === 'waiting' && (
            <WaitingFields key={task.state.kind} view={view} focusNonce={waitingNonce} onCancel={() => setEntering('none')} />
          )}

          {stateChoice === 'maybe' && (
            <div className="maybe-box">
              {task.state.kind === 'maybe' && !offered ? (
                <>
                  <label className="field-label" htmlFor={`remind-${task.id}`}>Remind me</label>
                  <div className="field-value">
                    <ReminderField taskId={task.id} remindAt={task.state.remindAt} focusNonce={maybeNonce} />
                  </div>
                </>
              ) : (
                <RemindForm
                  taskId={task.id}
                  submitLabel={offered ? 'Back to Maybe' : 'Move to Maybe'}
                  focusNonce={maybeNonce}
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
              onKeyDown={(e) => {
                if (e.key === 'Enter' && nextStep.trim() !== '') {
                  actions.addNextStep.mutate({ afterId: task.id, title: nextStep.trim() });
                  setNextStep('');
                }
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
