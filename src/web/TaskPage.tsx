import { Archive, ArrowRightCircle, Bell, CalendarClock, CircleCheck, CircleQuestionMark, Clock3, Hourglass, Inbox, Lightbulb, Link2, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { isActive, isFarOff, listColors, toTimestamp, type List, type ListId, type TaskId, type TaskViewName } from '../domain/index.ts';
import { formatSlot, parseWhen } from './when.ts';
import type { TaskView } from '../service/index.ts';
import { useActions, useToast } from './actions.tsx';
import { dayHeading, plural } from './format.ts';
import {
  byArchivedDesc,
  byCompletedDesc,
  byFocusThenAge,
  byNextReview,
  byReminder,
  byScheduleStart,
  doneWithinDay,
  groupByList,
  inViewOf,
  reminderDue,
  reviewDue,
  routeHref,
  slotState,
  type Model,
  type Route,
} from './model.ts';
import { useClock, type Clock } from './clock.tsx';
import { useListDrop } from './dragging.tsx';
import { parseRemind } from './remind.ts';
import { RemindInput } from './RemindField.tsx';
import { NowCard, NothingNow } from './NowCard.tsx';
import { DEFAULT_REVIEW_DAYS, TaskEditor, type EditorFocus } from './TaskEditor.tsx';
import { ReviewEvery, type IntervalInput } from './ReviewEvery.tsx';
import { TaskRow } from './TaskRow.tsx';

type SectionTone = 'plain' | 'now' | 'earlier' | 'today' | 'due' | 'offered';

type Section = {
  readonly key: string;
  readonly title: string | null;
  readonly tone: SectionTone;
  readonly tasks: readonly TaskView[];
  /** Folded away until asked for. */
  readonly folded?: true;
};

export const viewMeta: Record<TaskViewName, { title: string; icon: ReactNode; blurb: string }> = {
  focus: { title: 'Focus', icon: <Star size={20} className="icon-focus" fill="currentColor" />, blurb: 'What is happening now, the rest of today, check-ins that are due, and starred tasks.' },
  next: { title: 'Next', icon: <ArrowRightCircle size={20} className="icon-next" />, blurb: 'Everything you can do right now. Nothing here is waiting, blocked or more than a day away. Finished tasks stay for a day.' },
  waiting: { title: 'Waiting', icon: <Hourglass size={20} className="icon-waiting" />, blurb: 'Out of your hands for now. Each one comes back for review on schedule.' },
  blocked: { title: 'Blocked', icon: <Link2 size={20} className="icon-blocked" />, blurb: 'Tasks that wait for other tasks. They move to Next when their blockers are done.' },
  scheduled: { title: 'Scheduled', icon: <CalendarClock size={20} className="icon-scheduled" />, blurb: 'Planned for a time more than a day away. Each one moves to Next 24 hours before it starts.' },
  maybe: { title: 'Maybe', icon: <Lightbulb size={20} className="icon-maybe" />, blurb: 'Things you may never do but want to keep in sight. Ones with a reminder come back to Next on that day.' },
  done: { title: 'Done', icon: <CircleCheck size={20} className="icon-done" />, blurb: 'Completed tasks, newest first.' },
  archive: { title: 'Archive', icon: <Archive size={20} className="icon-archive" />, blurb: 'Things you decided not to do. They no longer block anything.' },
};

const emptyCopy: Record<TaskViewName | 'list', { title: string; body: string }> = {
  focus: { title: 'Nothing in Focus', body: 'Schedule a task (add “@ 15:00” when you type it) or star one to pin it here.' },
  next: { title: 'Nothing to do next', body: 'Add a task above, or check what is waiting.' },
  waiting: { title: 'Not waiting on anything', body: 'When a task depends on someone else, mark it Waiting so it comes back for review.' },
  blocked: { title: 'Nothing is blocked', body: 'Open a task and add a step under “Then” to start a sequence.' },
  scheduled: { title: 'Nothing planned further ahead', body: 'Press D on a task and type a day, like “fri 15:00”.' },
  maybe: { title: 'Nothing in Maybe', body: 'Add something above, or press M on any task you are no longer sure about.' },
  done: { title: 'No completed tasks yet', body: 'Finished tasks collect here.' },
  archive: { title: 'The archive is empty', body: 'Press A on a task you have decided not to do.' },
  list: { title: 'This list is empty', body: 'Add a task above. It will show up in Next too.' },
};

const sectionsFor = (route: Exclude<Route, { kind: 'history' }>, model: Model, clock: Clock): readonly Section[] => {
  const all = model.views;
  if (route.kind === 'list') {
    const inList = all.filter((v) => v.task.listId === route.id);
    const of = (kind: TaskView['status']['kind']) => inList.filter((v) => v.status.kind === kind);
    const maybe = of('maybe');
    return [
      { key: 'offered', title: 'From Maybe', tone: 'offered', tasks: maybe.filter(reminderDue).sort(byReminder) },
      { key: 'next', title: 'Next', tone: 'plain', tasks: of('next').sort(byFocusThenAge) },
      { key: 'waiting', title: 'Waiting', tone: 'plain', tasks: of('waiting').sort(byNextReview) },
      { key: 'blocked', title: 'Blocked', tone: 'plain', tasks: of('blocked').sort(byFocusThenAge) },
      { key: 'scheduled', title: 'Scheduled', tone: 'plain', tasks: of('scheduled').sort(byScheduleStart) },
      { key: 'maybe', title: 'Maybe', tone: 'plain', tasks: maybe.filter((v) => !reminderDue(v)).sort(byReminder) },
      { key: 'done', title: 'Done', tone: 'plain', tasks: of('done').sort(byCompletedDesc), folded: true },
      { key: 'archive', title: 'Archive', tone: 'plain', tasks: of('archived').sort(byArchivedDesc), folded: true },
    ];
  }
  const tasks = all.filter(inViewOf(route.view, clock.view));
  switch (route.view) {
    case 'focus': {
      // Each task lands in the first section that claims it.
      const slot = (v: TaskView) => slotState(v, clock.view.now);
      const scheduledToday = (v: TaskView) => v.task.schedule !== null && v.task.schedule.start < clock.view.horizon;
      const now = tasks.filter((v) => slot(v) === 'now');
      const earlier = tasks.filter((v) => slot(v) === 'over');
      const today = tasks.filter((v) => slot(v) === 'upcoming' && scheduledToday(v));
      const claimed = new Set([...now, ...earlier, ...today]);
      const due = tasks.filter((v) => !claimed.has(v) && reviewDue(v));
      const starred = tasks.filter((v) => !claimed.has(v) && !reviewDue(v));
      return [
        { key: 'now', title: 'Now', tone: 'now', tasks: now.sort(byScheduleStart) },
        { key: 'earlier', title: 'Earlier', tone: 'earlier', tasks: earlier.sort(byScheduleStart) },
        { key: 'today', title: 'Later today', tone: 'today', tasks: today.sort(byScheduleStart) },
        { key: 'due', title: 'Due for review', tone: 'due', tasks: due.sort(byNextReview) },
        { key: 'starred', title: 'Starred', tone: 'plain', tasks: starred.sort(byFocusThenAge) },
      ];
    }
    case 'waiting':
      return [
        { key: 'due', title: 'Due for review', tone: 'due', tasks: tasks.filter(reviewDue).sort(byNextReview) },
        { key: 'rest', title: 'Not due yet', tone: 'plain', tasks: tasks.filter((v) => !reviewDue(v)).sort(byNextReview) },
      ];
    case 'next': {
      const offered = tasks.filter(reminderDue);
      return [
        { key: 'offered', title: 'From Maybe', tone: 'offered', tasks: offered.sort(byReminder) },
        {
          key: 'all',
          title: null,
          tone: 'plain',
          // Recently finished tasks come last, so they end up at the bottom of their list.
          tasks: [
            ...tasks.filter((v) => !reminderDue(v)).sort(byFocusThenAge),
            ...all.filter((v) => doneWithinDay(v, clock.view.now)).sort(byCompletedDesc),
          ],
        },
      ];
    }
    case 'scheduled':
      return [{ key: 'all', title: null, tone: 'plain', tasks: tasks.sort(byScheduleStart) }];
    case 'maybe':
      return [{ key: 'all', title: null, tone: 'plain', tasks: tasks.sort(byReminder) }];
    case 'archive':
      return [{ key: 'all', title: null, tone: 'plain', tasks: tasks.sort(byArchivedDesc) }];
    case 'blocked':
      return [{ key: 'all', title: null, tone: 'plain', tasks: tasks.sort(byFocusThenAge) }];
    case 'done': {
      const days = new Map<string, TaskView[]>();
      for (const v of tasks.sort(byCompletedDesc)) {
        if (v.task.state.kind !== 'done') continue;
        const day = dayHeading(v.task.state.completedAt);
        days.set(day, [...(days.get(day) ?? []), v]);
      }
      return [...days].map(([day, list]) => ({ key: day, title: day, tone: 'plain' as const, tasks: list }));
    }
  }
};

export const QUICK_ADD_ID = 'quick-add-input';
const REVIEW_INPUT_ID = 'quick-add-review';
const REMIND_INPUT_ID = 'quick-add-remind';

type QuickAddMode =
  | { readonly kind: 'plain'; readonly placeholder: string; readonly listId: ListId | null; readonly focused: boolean }
  | { readonly kind: 'waiting' }
  | { readonly kind: 'maybe' };

/** "Call the bank @ tomorrow 10:00" → the title and the typed time after the last " @ ". */
const splitSchedule = (text: string): { readonly title: string; readonly when: string | null } => {
  const at = text.lastIndexOf(' @');
  return at === -1 ? { title: text, when: null } : { title: text.slice(0, at), when: text.slice(at + 2) };
};

const QuickAdd = ({ mode }: { mode: QuickAddMode }) => {
  const actions = useActions();
  const toast = useToast();
  const clock = useClock();
  const [title, setTitle] = useState('');
  // Maybe tasks have no time slot, so there “@” is just text.
  const typed = mode.kind === 'maybe' ? { title, when: null } : splitSchedule(title);
  const when = typed.when === null ? ({ kind: 'empty' } as const) : parseWhen(typed.when, clock.now);
  const [remindText, setRemindText] = useState('');
  const remind = parseRemind(remindText, clock.now);
  const [waitingFor, setWaitingFor] = useState('');
  const [review, setReview] = useState<IntervalInput>({ kind: 'valid', days: DEFAULT_REVIEW_DAYS });
  const [lastValidDays, setLastValidDays] = useState(DEFAULT_REVIEW_DAYS);
  const input = useRef<HTMLInputElement>(null);
  const waitingInput = useRef<HTMLInputElement>(null);

  const submit = () => {
    const t = typed.title.trim();
    if (t === '' || when.kind === 'invalid') return;
    const schedule =
      when.kind === 'valid' ? { schedule: { start: toTimestamp(when.start), minutes: when.minutes } } : {};
    if (mode.kind === 'waiting') {
      if (waitingFor.trim() === '') {
        waitingInput.current?.focus();
        return;
      }
      if (review.kind === 'invalid') {
        document.getElementById(REVIEW_INPUT_ID)?.focus();
        return;
      }
      actions.createTask.mutate({ title: t, waiting: { waitingFor: waitingFor.trim(), reviewEveryDays: review.days }, ...schedule });
      setWaitingFor('');
    } else if (mode.kind === 'maybe') {
      if (remind.kind === 'invalid') {
        document.getElementById(REMIND_INPUT_ID)?.focus();
        return;
      }
      actions.createTask.mutate({ title: t, maybe: { remindAt: remind.kind === 'valid' ? toTimestamp(remind.at) : null } });
      setRemindText('');
    } else {
      actions.createTask.mutate({
        title: t,
        ...(mode.listId === null ? {} : { listId: mode.listId }),
        // On Focus, a scheduled task shows up by its time; only unscheduled ones need the star.
        ...(mode.focused && when.kind !== 'valid' ? { focused: true } : {}),
        ...schedule,
      });
      // Focus and Next don't show it yet, so say where it went.
      if (mode.listId === null && schedule.schedule !== undefined && isFarOff(schedule.schedule, clock.view.now)) {
        toast('info', 'Added to Scheduled. It moves to Next a day before.');
      }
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
        placeholder={mode.kind === 'waiting' ? 'What are you waiting on?' : mode.kind === 'maybe' ? 'What might you do one day?' : mode.placeholder}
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
      {mode.kind === 'maybe' && (
        <>
          <Bell size={14} className="icon-maybe" />
          <RemindInput id={REMIND_INPUT_ID} text={remindText} onText={setRemindText} focusNonce={0} onKeyDown={onKey} />
        </>
      )}
      {when.kind === 'valid' ? (
        <span className="when-preview">
          <CalendarClock size={13} /> {formatSlot(when.start, when.minutes, clock.now)}
        </span>
      ) : when.kind === 'invalid' ? (
        <span className="when-preview is-invalid">{when.reason}</span>
      ) : (
        mode.kind !== 'maybe' && <span className="hint"><kbd>N</kbd> new · <kbd>@</kbd> time · <kbd>?</kbd> shortcuts</span>
      )}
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

/** Tasks of one list inside a section: the list's name with its tasks nested under it. */
const Sublist = ({ section, list, count, children }: { section: string; list: List; count: number; children: ReactNode }) => {
  const drop = useListDrop(section, list.id);
  return (
    <li ref={drop.ref} className={`sublist${drop.isTarget ? ' is-target' : ''}`}>
      <a className={`sublist-head c-${list.color}`} href={routeHref({ kind: 'list', id: list.id })} title={`Open list ${list.name}`}>
        <span className="list-dot" />
        {list.name} {count > 0 && <span className="count num">{count}</span>}
      </a>
      <ul className="rows">{children}</ul>
    </li>
  );
};

/** A section's tasks: those in no list first, then one sublist per list. */
const SublistedRows = ({
  section,
  model,
  renderTask,
}: {
  section: Section;
  model: Model;
  renderTask: (v: TaskView) => ReactNode;
}) => {
  const drop = useListDrop(section.key, null);
  const { loose, groups } = groupByList(section.tasks, model);
  return (
    <>
      {loose.length > 0 && (
        <ul ref={drop.ref} className={`rows loose${drop.isTarget ? ' is-target' : ''}`}>{loose.map(renderTask)}</ul>
      )}
      {groups.length > 0 && (
        <ul className="sublists">
          {groups.map((g) => (
            <Sublist key={g.list.id} section={section.key} list={g.list} count={g.tasks.filter((v) => v.status.kind !== 'done').length}>
              {g.tasks.map(renderTask)}
            </Sublist>
          ))}
        </ul>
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
  onDoneThen,
  onReschedule,
  onClose,
  onOpenTask,
}: {
  route: Exclude<Route, { kind: 'history' }>;
  model: Model;
  expanded: Expanded | null;
  selectedId: TaskId | null;
  onOpen: (id: TaskId) => void;
  onDoneThen: (view: TaskView) => void;
  onReschedule: (id: TaskId) => void;
  onClose: () => void;
  onOpenTask: (id: TaskId) => void;
}) => {
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const clock = useClock();
  const allSections = sectionsFor(route, model, clock);
  const sections = allSections.filter((s) => s.tasks.length > 0);
  const isFocus = route.kind === 'view' && route.view === 'focus';
  const nothingNow = isFocus && !sections.some((s) => s.tone === 'now');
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
      ? { kind: 'plain', placeholder: `Add to ${list?.name ?? 'list'}… (“@ 15:00” schedules it)`, listId: route.id, focused: false }
      : route.view === 'waiting'
        ? { kind: 'waiting' }
        : route.view === 'focus'
          ? { kind: 'plain', placeholder: 'Add a task… (end with “@ 15:00” to schedule it, otherwise it gets a star)', listId: null, focused: true }
          : route.view === 'maybe'
            ? { kind: 'maybe' }
            : route.view === 'next'
              ? { kind: 'plain', placeholder: 'Add a task… (end with “@ 15:00” to schedule it)', listId: null, focused: false }
              : null;

  const openCount = route.kind === 'list' ? model.views.filter((v) => v.task.listId === route.id && isActive(v.status)).length : 0;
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

      {nothingNow && <NothingNow model={model} />}

      {total === 0 ? (
        <div className="empty">
          <Inbox size={28} />
          <strong>{empty.title}</strong>
          {empty.body}
        </div>
      ) : (
        sections.map((section) => {
          const collapsed = section.folded === true && !unfolded.has(section.key);
          const toggle = () =>
            setUnfolded((keys) => {
              const next = new Set(keys);
              if (!next.delete(section.key)) next.add(section.key);
              return next;
            });
          const renderTask = (v: TaskView) =>
            v.task.id === expanded?.id ? (
              <TaskEditor key={v.task.id} view={v} model={model} focus={expanded.focus} onClose={onClose} onDoneThen={onDoneThen} onOpenTask={onOpenTask} />
            ) : section.tone === 'now' ? (
              <NowCard key={v.task.id} view={v} model={model} selected={v.task.id === selectedId} onOpen={() => onOpen(v.task.id)} onDoneThen={onDoneThen} />
            ) : (
              <TaskRow
                key={v.task.id}
                view={v}
                model={model}
                selected={v.task.id === selectedId}
                onOpen={() => onOpen(v.task.id)}
                onDoneThen={onDoneThen}
                onReschedule={onReschedule}
              />
            );
          return (
            <section className={`section tone-${section.tone}`} key={section.key} aria-label={section.title ?? undefined}>
              {section.title !== null && section.tone !== 'now' && (
                <div className={`section-head tone-${section.tone}`}>
                  {section.tone === 'due' && <Hourglass size={14} />}
                  {section.tone === 'earlier' && <CircleQuestionMark size={14} />}
                  {section.tone === 'today' && <Clock3 size={14} />}
                  {section.tone === 'offered' && <Lightbulb size={14} />}
                  {section.title} <span className="count num">{section.tasks.length}</span>
                  {section.tone === 'offered' && <span className="section-note">You asked to be reminded of these.</span>}
                  {section.folded === true && (
                    <button type="button" className="link-button" style={{ marginLeft: 'auto' }} aria-expanded={!collapsed} onClick={toggle}>
                      {collapsed ? 'Show' : 'Hide'}
                    </button>
                  )}
                </div>
              )}
              {!collapsed &&
                (route.kind === 'list' || route.view === 'done' ? (
                  <ul className="rows">{section.tasks.map(renderTask)}</ul>
                ) : (
                  <SublistedRows section={section} model={model} renderTask={renderTask} />
                ))}
            </section>
          );
        })
      )}
    </>
  );
};
