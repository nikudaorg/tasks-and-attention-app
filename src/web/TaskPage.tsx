import { CircleCheck, Hourglass, Inbox, Link2, Pencil, Plus, Star, Trash2, ArrowRightCircle } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { listColors, type List, type ListId, type TaskId, type TaskViewName } from '../domain/index.ts';
import type { TaskView } from '../service/index.ts';
import { useActions } from './actions.tsx';
import { dayHeading, plural } from './format.ts';
import {
  byCompletedDesc,
  byFocusThenAge,
  byNextReview,
  inViewOf,
  reviewDue,
  type Model,
  type Route,
} from './model.ts';
import { DEFAULT_REVIEW_DAYS, TaskEditor, type EditorFocus } from './TaskEditor.tsx';
import { ReviewEvery, type IntervalInput } from './ReviewEvery.tsx';
import { TaskRow } from './TaskRow.tsx';

type Section = { readonly key: string; readonly title: string | null; readonly tone?: 'due'; readonly tasks: readonly TaskView[] };

export const viewMeta: Record<TaskViewName, { title: string; icon: ReactNode; blurb: string }> = {
  focus: { title: 'Focus', icon: <Star size={20} className="icon-focus" fill="currentColor" />, blurb: 'Starred tasks, plus anything waiting that is due for a check-in.' },
  next: { title: 'Next', icon: <ArrowRightCircle size={20} className="icon-next" />, blurb: 'Everything you can do right now. Nothing here is waiting or blocked.' },
  waiting: { title: 'Waiting', icon: <Hourglass size={20} className="icon-waiting" />, blurb: 'Out of your hands for now. Each one comes back for review on schedule.' },
  blocked: { title: 'Blocked', icon: <Link2 size={20} className="icon-blocked" />, blurb: 'Tasks that wait for other tasks. They move to Next when their blockers are done.' },
  done: { title: 'Done', icon: <CircleCheck size={20} className="icon-done" />, blurb: 'Completed tasks, newest first.' },
};

const emptyCopy: Record<TaskViewName | 'list', { title: string; body: string }> = {
  focus: { title: 'Nothing in Focus', body: 'Star a task to pin it here for today.' },
  next: { title: 'Nothing to do next', body: 'Add a task above, or check what is waiting.' },
  waiting: { title: 'Not waiting on anything', body: 'When a task depends on someone else, mark it Waiting so it comes back for review.' },
  blocked: { title: 'Nothing is blocked', body: 'Open a task and add a step under “Then” to start a sequence.' },
  done: { title: 'No completed tasks yet', body: 'Finished tasks collect here.' },
  list: { title: 'This list is empty', body: 'Add a task above. It will show up in Next too.' },
};

const sectionsFor = (route: Route, model: Model): readonly Section[] => {
  const all = model.views;
  if (route.kind === 'list') {
    const inList = all.filter((v) => v.task.listId === route.id);
    const of = (kind: TaskView['status']['kind']) => inList.filter((v) => v.status.kind === kind);
    return [
      { key: 'next', title: 'Next', tasks: of('next').sort(byFocusThenAge) },
      { key: 'waiting', title: 'Waiting', tasks: of('waiting').sort(byNextReview) },
      { key: 'blocked', title: 'Blocked', tasks: of('blocked').sort(byFocusThenAge) },
      { key: 'done', title: 'Done', tasks: of('done').sort(byCompletedDesc) },
    ];
  }
  if (route.kind === 'history') return [];
  const tasks = all.filter(inViewOf(route.view));
  switch (route.view) {
    case 'focus':
    case 'waiting':
      return [
        { key: 'due', title: 'Due for review', tone: 'due', tasks: tasks.filter(reviewDue).sort(byNextReview) },
        {
          key: 'rest',
          title: route.view === 'focus' ? 'Starred' : 'Not due yet',
          tasks: tasks.filter((v) => !reviewDue(v)).sort(route.view === 'focus' ? byFocusThenAge : byNextReview),
        },
      ];
    case 'next':
    case 'blocked':
      return [{ key: 'all', title: null, tasks: tasks.sort(byFocusThenAge) }];
    case 'done': {
      const days = new Map<string, TaskView[]>();
      for (const v of tasks.sort(byCompletedDesc)) {
        if (v.task.state.kind !== 'done') continue;
        const day = dayHeading(v.task.state.completedAt);
        days.set(day, [...(days.get(day) ?? []), v]);
      }
      return [...days].map(([day, list]) => ({ key: day, title: day, tasks: list }));
    }
  }
};

export const QUICK_ADD_ID = 'quick-add-input';
const REVIEW_INPUT_ID = 'quick-add-review';

type QuickAddMode =
  | { readonly kind: 'plain'; readonly placeholder: string; readonly listId: ListId | null; readonly focused: boolean }
  | { readonly kind: 'waiting' };

const QuickAdd = ({ mode }: { mode: QuickAddMode }) => {
  const actions = useActions();
  const [title, setTitle] = useState('');
  const [waitingFor, setWaitingFor] = useState('');
  const [review, setReview] = useState<IntervalInput>({ kind: 'valid', days: DEFAULT_REVIEW_DAYS });
  const [lastValidDays, setLastValidDays] = useState(DEFAULT_REVIEW_DAYS);
  const input = useRef<HTMLInputElement>(null);
  const waitingInput = useRef<HTMLInputElement>(null);

  const submit = () => {
    const t = title.trim();
    if (t === '') return;
    if (mode.kind === 'waiting') {
      if (waitingFor.trim() === '') {
        waitingInput.current?.focus();
        return;
      }
      if (review.kind === 'invalid') {
        document.getElementById(REVIEW_INPUT_ID)?.focus();
        return;
      }
      actions.createTask.mutate({ title: t, waiting: { waitingFor: waitingFor.trim(), reviewEveryDays: review.days } });
      setWaitingFor('');
    } else {
      actions.createTask.mutate({
        title: t,
        ...(mode.listId === null ? {} : { listId: mode.listId }),
        ...(mode.focused ? { focused: true } : {}),
      });
    }
    setTitle('');
    input.current?.focus();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') submit();
    if (e.key === 'Escape') (e.target as HTMLInputElement).blur();
  };

  return (
    <div className="quick-add">
      <Plus size={17} className="icon-next" />
      <input
        ref={input}
        id={QUICK_ADD_ID}
        aria-label="New task"
        placeholder={mode.kind === 'waiting' ? 'What are you waiting on?' : mode.placeholder}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={onKey}
      />
      {mode.kind === 'waiting' && (
        <input
          ref={waitingInput}
          aria-label="Waiting for"
          placeholder="Waiting for whom?"
          value={waitingFor}
          onChange={(e) => setWaitingFor(e.target.value)}
          onKeyDown={onKey}
        />
      )}
      {mode.kind === 'waiting' && (
        <ReviewEvery
          id={REVIEW_INPUT_ID}
          days={lastValidDays}
          commit="onEveryChange"
          onChange={(input) => {
            setReview(input);
            if (input.kind === 'valid') setLastValidDays(input.days);
          }}
          onKeyDown={onKey}
        />
      )}
      <span className="hint"><kbd>N</kbd> new · <kbd>↵</kbd> add · <kbd>?</kbd> shortcuts</span>
    </div>
  );
};

const ListHeader = ({ list, count }: { list: List; count: number }) => {
  const actions = useActions();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(list.name);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    setName(list.name);
  }, [list.name]);

  const saveName = () => {
    if (name.trim() !== '' && name.trim() !== list.name) actions.updateList.mutate({ id: list.id, name: name.trim() });
  };

  return (
    <>
      <div className="page-head">
        <span className={`list-dot c-${list.color}`} style={{ width: 14, height: 14 }} />
        {editing ? (
          <input
            autoFocus
            className="text-input"
            style={{ fontSize: 18, fontWeight: 700, height: 34 }}
            aria-label="List name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
        ) : (
          <h1>{list.name}</h1>
        )}
        <button type="button" className="icon-button" aria-label="Edit list" aria-pressed={editing} onClick={() => setEditing((v) => !v)}>
          <Pencil size={14} />
        </button>
      </div>
      {editing ? (
        <div className="page-sub" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span>Colour</span>
          {listColors.map((c) => (
            <button
              key={c}
              type="button"
              className={`list-pill pill c-${c}`}
              aria-label={c}
              aria-pressed={c === list.color}
              style={{ outline: c === list.color ? '2px solid var(--c)' : 'none', outlineOffset: 1 }}
              onClick={() => actions.updateList.mutate({ id: list.id, color: c })}
            >
              <span className="list-dot" />
            </button>
          ))}
          <span style={{ flex: 1 }} />
          {confirmDelete ? (
            <>
              <span>Delete the list? Its tasks stay, without a list.</span>
              <button type="button" className="danger-button" onClick={() => {
                actions.deleteList.mutate({ id: list.id });
                location.hash = '#/next';
              }}>Delete list</button>
              <button type="button" className="link-button" onClick={() => setConfirmDelete(false)}>Cancel</button>
            </>
          ) : (
            <button type="button" className="link-button danger" onClick={() => setConfirmDelete(true)}>
              <Trash2 size={13} /> Delete list
            </button>
          )}
        </div>
      ) : (
        <p className="page-sub">{plural(count, 'open task')}. A list groups tasks by context; each task keeps its own blockers.</p>
      )}
    </>
  );
};

export type Expanded = { readonly id: TaskId; readonly focus: EditorFocus };

export const TaskPage = ({
  route,
  model,
  expanded,
  selectedId,
  onOpen,
  onClose,
  onOpenTask,
}: {
  route: Exclude<Route, { kind: 'history' }>;
  model: Model;
  expanded: Expanded | null;
  selectedId: TaskId | null;
  onOpen: (id: TaskId) => void;
  onClose: () => void;
  onOpenTask: (id: TaskId) => void;
}) => {
  const [showDone, setShowDone] = useState(false);
  const sections = sectionsFor(route, model).filter((s) => s.tasks.length > 0);
  const list = route.kind === 'list' ? model.listsById.get(route.id) : undefined;

  if (route.kind === 'list' && list === undefined) {
    return (
      <div className="empty">
        <Inbox size={28} />
        <strong>This list no longer exists</strong>
        It may have been deleted or restored away. <a href="#/next">Go to Next</a>
      </div>
    );
  }

  const quickAdd: QuickAddMode | null =
    route.kind === 'list'
      ? { kind: 'plain', placeholder: `Add to ${list?.name ?? 'list'}…`, listId: route.id, focused: false }
      : route.view === 'waiting'
        ? { kind: 'waiting' }
        : route.view === 'focus'
          ? { kind: 'plain', placeholder: 'Add a starred task…', listId: null, focused: true }
          : route.view === 'next'
            ? { kind: 'plain', placeholder: 'Add a task…', listId: null, focused: false }
            : null;

  const openCount = route.kind === 'list' ? sections.filter((s) => s.key !== 'done').reduce((n, s) => n + s.tasks.length, 0) : 0;
  const total = sections.reduce((n, s) => n + s.tasks.length, 0);
  const empty = emptyCopy[route.kind === 'list' ? 'list' : route.view];

  return (
    <>
      {route.kind === 'list' && list !== undefined ? (
        <ListHeader list={list} count={openCount} />
      ) : route.kind === 'view' ? (
        <>
          <div className="page-head">
            {viewMeta[route.view].icon}
            <h1>{viewMeta[route.view].title}</h1>
          </div>
          <p className="page-sub">{viewMeta[route.view].blurb}</p>
        </>
      ) : null}

      {quickAdd !== null && <QuickAdd key={route.kind === 'list' ? route.id : route.view} mode={quickAdd} />}

      {total === 0 ? (
        <div className="empty">
          <Inbox size={28} />
          <strong>{empty.title}</strong>
          {empty.body}
        </div>
      ) : (
        sections.map((section) => {
          const collapsed = route.kind === 'list' && section.key === 'done' && !showDone;
          return (
            <section className="section" key={section.key} aria-label={section.title ?? undefined}>
              {section.title !== null && (
                <div className={`section-head${section.tone === 'due' ? ' due' : ''}`}>
                  {section.tone === 'due' && <Hourglass size={14} />}
                  {section.title} <span className="count num">{section.tasks.length}</span>
                  {route.kind === 'list' && section.key === 'done' && (
                    <button type="button" className="link-button" style={{ marginLeft: 'auto' }} onClick={() => setShowDone((v) => !v)}>
                      {showDone ? 'Hide' : 'Show'}
                    </button>
                  )}
                </div>
              )}
              {!collapsed && (
                <ul className="rows">
                  {section.tasks.map((v) =>
                    v.task.id === expanded?.id ? (
                      <TaskEditor key={v.task.id} view={v} model={model} focus={expanded.focus} onClose={onClose} onOpenTask={onOpenTask} />
                    ) : (
                      <TaskRow
                        key={v.task.id}
                        view={v}
                        model={model}
                        selected={v.task.id === selectedId}
                        showList={route.kind !== 'list'}
                        onOpen={() => onOpen(v.task.id)}
                      />
                    ),
                  )}
                </ul>
              )}
            </section>
          );
        })
      )}
    </>
  );
};
