import { useInfiniteQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, History, RotateCcw } from 'lucide-react';
import { Fragment, useState } from 'react';
import { describeInterval, type BoardItem, type Change, type EntityDiff, type Task } from '../domain/index.ts';
import { useActions } from './actions.tsx';
import { trpc } from './client.ts';
import { dateTime, dayHeading, timeOfDay } from './format.ts';
import { formatMoment, formatSchedule } from './when.ts';
import type { Model } from './model.ts';

const sourceLabel = (source: Change['source']): { text: string; kind: Change['source']['kind'] } => {
  switch (source.kind) {
    case 'ui':
      return { text: 'You', kind: 'ui' };
    case 'agent':
      return { text: source.agentName ?? 'Agent', kind: 'agent' };
    case 'restore':
      return { text: 'Restore', kind: 'restore' };
    case 'undo':
      return { text: 'Undo', kind: 'undo' };
  }
};

const stateText = (task: Task): string => {
  switch (task.state.kind) {
    case 'open':
      return 'Open';
    case 'later':
      return 'Later';
    case 'done':
      return 'Done';
    case 'archived':
      return 'Archived';
    case 'maybe':
      return task.state.remindAt === null ? 'Maybe' : `Maybe (reminder ${formatMoment(task.state.remindAt, new Date())})`;
    case 'waiting':
      return `Waiting (asks ${describeInterval(task.state.again)})`;
  }
};

type Line = { readonly what: string; readonly before: string | null; readonly after: string | null };

const taskLines = (before: Task, after: Task, model: Model, listName: (id: Task['listId']) => string): Line[] => {
  const title = (id: Task['id']) => model.byId.get(id)?.task.title ?? 'deleted task';
  const lines: Line[] = [];
  if (before.title !== after.title) lines.push({ what: 'Title', before: before.title, after: after.title });
  if (before.notes !== after.notes) lines.push({ what: 'Notes', before: before.notes || '(empty)', after: after.notes || '(empty)' });
  if (stateText(before) !== stateText(after)) lines.push({ what: 'State', before: stateText(before), after: stateText(after) });
  else if (before.state.kind === 'waiting' && after.state.kind === 'waiting' && before.state.remindAt !== after.state.remindAt) {
    lines.push({ what: 'Reminder', before: formatMoment(before.state.remindAt, new Date()), after: formatMoment(after.state.remindAt, new Date()) });
  }
  if (before.listId !== after.listId) lines.push({ what: 'List', before: listName(before.listId), after: listName(after.listId) });
  const when = (t: Task) => (t.schedule === null ? 'Not scheduled' : formatSchedule(t.schedule, new Date()));
  if (when(before) !== when(after)) lines.push({ what: 'When', before: when(before), after: when(after) });
  if (before.focused !== after.focused) lines.push({ what: 'Focus', before: before.focused ? 'Starred' : 'Not starred', after: after.focused ? 'Starred' : 'Not starred' });
  const added = after.blockedBy.filter((id) => !before.blockedBy.includes(id));
  const removed = before.blockedBy.filter((id) => !after.blockedBy.includes(id));
  if (added.length > 0 || removed.length > 0) {
    lines.push({
      what: 'Blocked by',
      before: removed.length > 0 ? removed.map(title).join(', ') : null,
      after: added.length > 0 ? added.map(title).join(', ') : null,
    });
  }
  return lines;
};

type DiffLine = { readonly what: string; readonly before: string | null; readonly after: string | null };

/** How a board item reads in the history. */
const boardItemName = (item: BoardItem, model: Model): string => {
  switch (item.kind) {
    case 'card':
      return `Card: ${model.byId.get(item.taskId)?.task.title ?? 'a deleted task'}`;
    case 'text':
      return `Text: ${item.text}`;
    case 'stroke':
      return 'Drawing';
    case 'shape':
      return `${item.shape[0]?.toUpperCase() ?? ''}${item.shape.slice(1)}`;
  }
};

/** Cards and shapes have a size. */
const sizeText = (item: BoardItem): string | null =>
  item.kind === 'card' || item.kind === 'shape' ? `${Math.round(Math.abs(item.w))}×${Math.round(Math.abs(item.h))}` : null;

const sizeLine = (before: BoardItem, after: BoardItem): DiffLine[] => {
  const [b, a] = [sizeText(before), sizeText(after)];
  return b !== null && a !== null && b !== a ? [{ what: 'Size', before: b, after: a }] : [];
};

const boardLines = (before: BoardItem, after: BoardItem): DiffLine[] => [
  ...(before.x !== after.x || before.y !== after.y ? [{ what: 'Place', before: 'Moved', after: null }] : []),
  ...sizeLine(before, after),
  ...(before.kind === 'text' && after.kind === 'text' && before.text !== after.text ? [{ what: 'Text', before: before.text, after: after.text }] : []),
];

/** One entity's change: what it was called, and the lines that changed. */
const diffParts = (diff: EntityDiff, model: Model, listName: (id: Task['listId']) => string) => {
  switch (diff.entity) {
    case 'task':
      return {
        entity: 'Task',
        name: (diff.after ?? diff.before)?.title ?? '',
        lines: diff.before !== null && diff.after !== null ? taskLines(diff.before, diff.after, model, listName) : [],
      };
    case 'list': {
      const { before, after } = diff;
      return {
        entity: 'List',
        name: (after ?? before)?.name ?? '',
        lines:
          before !== null && after !== null
            ? [
                ...(before.name !== after.name ? [{ what: 'List name', before: before.name, after: after.name }] : []),
                ...(before.color !== after.color ? [{ what: 'List colour', before: before.color, after: after.color }] : []),
              ]
            : [],
      };
    }
    case 'boardItem': {
      const item = diff.after ?? diff.before;
      return {
        entity: 'Board',
        name: item === null ? '' : boardItemName(item, model),
        lines: diff.before !== null && diff.after !== null ? boardLines(diff.before, diff.after) : [],
      };
    }
  }
};

const DiffDetail = ({ diff, model }: { diff: EntityDiff; model: Model }) => {
  const listName = (id: Task['listId']) => (id === null ? 'No list' : (model.listsById.get(id)?.name ?? 'deleted list'));
  const { entity, name, lines } = diffParts(diff, model, listName);
  if (diff.before === null) {
    return <div className="diff-line"><span className="what">{entity} added</span><span className="diff-new">{name}</span></div>;
  }
  if (diff.after === null) {
    return <div className="diff-line"><span className="what">{entity} removed</span><span className="diff-old">{name}</span></div>;
  }
  return (
    <>
      <div className="diff-line"><span className="what">{entity}</span><strong>{name}</strong></div>
      {lines.map((l) => (
        <div className="diff-line" key={l.what}>
          <span className="what">{l.what}</span>
          {l.before !== null && <span className="diff-old">{l.before}</span>}
          {l.before !== null && l.after !== null && <span aria-hidden>→</span>}
          {l.after !== null && <span className="diff-new">{l.after}</span>}
        </div>
      ))}
    </>
  );
};

const ChangeItem = ({ change, model, isLatest }: { change: Change; model: Model; isLatest: boolean }) => {
  const actions = useActions();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const source = sourceLabel(change.source);
  return (
    <li className="change">
      <div className="change-row">
        <span className="change-time num" title={dateTime(change.at)}>{timeOfDay(change.at)}</span>
        <span className={`pill source ${source.kind}`}>{source.text}</span>
        <button type="button" className="change-summary" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {change.summary}
        </button>
        <span className="num" style={{ color: 'var(--ink-4)', fontSize: 12 }}>#{change.id}</span>
        <button type="button" className="icon-button" aria-label={open ? 'Hide details' : 'Show details'} onClick={() => setOpen((o) => !o)}>
          {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>
        {!isLatest && (
          <button type="button" className="mini-button restore" aria-expanded={confirming} onClick={() => setConfirming(true)} title="Make everything look as it did right after this change">
            <RotateCcw size={12} /> Restore to here
          </button>
        )}
      </div>
      {open && (
        <div className="change-detail">
          {change.diffs.map((d) => (
            <Fragment key={`${d.entity}-${d.id}`}>
              <DiffDetail diff={d} model={model} />
            </Fragment>
          ))}
        </div>
      )}
      {confirming && (
        <div className="restore-confirm" role="alertdialog" aria-label="Confirm restore">
          <span>
            Restore everything to how it was right after this change ({dateTime(change.at)})? This is recorded as a new change, so you can undo it the same way.
          </span>
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              actions.restore.mutate({ toChangeId: change.id });
              setConfirming(false);
            }}
          >
            Restore
          </button>
          <button type="button" className="link-button" onClick={() => setConfirming(false)}>Cancel</button>
        </div>
      )}
    </li>
  );
};

export const HistoryView = ({ model }: { model: Model }) => {
  const query = useInfiniteQuery(
    trpc.history.infiniteQueryOptions({ limit: 50 }, { getNextPageParam: (page) => page.nextCursor }),
  );
  const changes = query.data?.pages.flatMap((p) => p.changes) ?? [];
  const latestId = changes[0]?.id;
  const days: [string, Change[]][] = [];
  for (const change of changes) {
    const day = dayHeading(change.at);
    const last = days.at(-1);
    if (last !== undefined && last[0] === day) last[1].push(change);
    else days.push([day, [change]]);
  }

  return (
    <>
      <div className="page-head">
        <History size={20} className="icon-history" />
        <h1>History</h1>
      </div>
      <p className="page-sub">
        Every change, from you or an agent. Restoring adds a new change on top, so nothing here is ever lost.
      </p>
      {query.isPending ? (
        <div className="empty">Loading history…</div>
      ) : query.isError ? (
        <div className="empty"><strong>Could not load history</strong>{query.error.message}</div>
      ) : changes.length === 0 ? (
        <div className="empty"><History size={28} /><strong>No changes yet</strong>Changes appear here as you and your agents work.</div>
      ) : (
        days.map(([day, list]) => (
          <section key={day}>
            <h2 className="history-day">{day}</h2>
            <ul className="rows">
              {list.map((c) => (
                <ChangeItem key={c.id} change={c} model={model} isLatest={c.id === latestId} />
              ))}
            </ul>
          </section>
        ))
      )}
      {query.hasNextPage && (
        <button type="button" className="mini-button load-more" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
          {query.isFetchingNextPage ? 'Loading…' : 'Show older changes'}
        </button>
      )}
    </>
  );
};
