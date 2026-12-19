import { Check, History, Keyboard, LogOut, Plus, Shapes } from 'lucide-react';
import { useState } from 'react';
import { isActive, listColors, taskViewNames, type List, type TaskViewName } from '../domain/index.ts';
import { useActions } from './actions.tsx';
import { useListDrop } from './dragging.tsx';
import { inViewOf, reminderDue, reviewDue, routeHref, slotState, type Model, type Route } from './model.ts';
import { useClock } from './clock.tsx';
import { viewMeta } from './TaskPage.tsx';

const isCurrent = (route: Route, target: Route): boolean =>
  route.kind === target.kind &&
  (route.kind !== 'view' || route.view === (target as typeof route).view) &&
  (route.kind !== 'list' || route.id === (target as typeof route).id);

/** Counts follow Nirvana: only lists that need attention shout; the rest stay quiet. */
const ViewCount = ({ view, model }: { view: TaskViewName; model: Model }) => {
  const { view: clock } = useClock();
  if (view === 'done' || view === 'archive') return null;
  const count = model.views.filter(inViewOf(view, clock)).length;
  if (view === 'focus' && model.views.some((v) => isActive(v.status) && slotState(v, clock.now) === 'now')) {
    return (
      <span className="badge now num" title="Something is scheduled right now">
        <span className="live-dot small" aria-hidden="true" /> {count}
      </span>
    );
  }
  if (view === 'waiting') {
    const due = model.views.filter(reviewDue).length;
    if (due > 0) return <span className="badge attention num" title={`${due} to check on`}>{due}</span>;
  }
  if (view === 'next') {
    const offered = model.views.filter(reminderDue).length;
    if (offered > 0) {
      return (
        <>
          <span className="badge maybe num" title={`${offered} from Maybe to decide on`}>{offered}</span>
          <span className="count num">{count}</span>
        </>
      );
    }
  }
  if (view === 'focus' && count > 0) return <span className="badge focus num">{count}</span>;
  return count > 0 ? <span className="count num">{count}</span> : null;
};

const ListItem = ({ list, route, model }: { list: List; route: Route; model: Model }) => {
  const drop = useListDrop('sidebar', list.id);
  const target: Route = { kind: 'list', id: list.id };
  const open = model.views.filter((v) => v.task.listId === list.id && isActive(v.status)).length;
  return (
    <a
      ref={drop.ref}
      className={`nav-item${drop.isTarget ? ' is-target' : ''}`}
      href={routeHref(target)}
      aria-current={isCurrent(route, target) ? 'page' : undefined}
    >
      <span className={`list-dot c-${list.color}`} style={{ margin: '0 3px' }} />
      <span className="label">{list.name}</span>
      {open > 0 && <span className="count num">{open}</span>}
    </a>
  );
};

const NewList = ({ colorIndex, onDone }: { colorIndex: number; onDone: () => void }) => {
  const actions = useActions();
  const [name, setName] = useState('');
  const color = listColors[colorIndex % listColors.length] ?? 'blue';
  const create = () => {
    if (name.trim() === '') return onDone();
    actions.createList.mutate(
      { name: name.trim(), color },
      { onSuccess: (list) => (location.hash = routeHref({ kind: 'list', id: list.id })) },
    );
    onDone();
  };
  return (
    <div className="nav-item" style={{ background: 'var(--bg)' }}>
      <span className={`list-dot c-${color}`} />
      <input
        autoFocus
        aria-label="New list name"
        placeholder="List name, e.g. Buy"
        style={{ border: 0, outline: 0, background: 'transparent', flex: 1, minWidth: 0 }}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={create}
        onKeyDown={(e) => {
          if (e.key === 'Enter') create();
          if (e.key === 'Escape') onDone();
        }}
      />
    </div>
  );
};

export const Sidebar = ({
  route,
  model,
  onNavigate,
  onLogout,
  onShowHelp,
}: {
  route: Route;
  model: Model;
  onNavigate: () => void;
  onLogout: () => void;
  onShowHelp: () => void;
}) => {
  const [adding, setAdding] = useState(false);
  return (
    <nav className="sidebar" aria-label="Lists" onClick={(e) => (e.target as HTMLElement).closest('a') !== null && onNavigate()}>
      <div className="brand">
        <span className="brand-mark"><Check size={14} strokeWidth={3} /></span>
        Todo
      </div>

      <div className="nav-group">
        {taskViewNames.map((view) => {
          const target: Route = { kind: 'view', view };
          return (
            <a key={view} className="nav-item" href={routeHref(target)} aria-current={isCurrent(route, target) ? 'page' : undefined}>
              {viewMeta[view].icon}
              <span className="label">{viewMeta[view].title}</span>
              <ViewCount view={view} model={model} />
            </a>
          );
        })}
        <a className="nav-item" href={routeHref({ kind: 'board' })} aria-current={route.kind === 'board' ? 'page' : undefined}>
          <Shapes size={18} className="icon-board" />
          <span className="label">Board</span>
        </a>
      </div>

      <div className="nav-heading">
        <span>Lists</span>
        <button type="button" className="icon-button" aria-label="New list" title="New list" onClick={() => setAdding(true)}>
          <Plus size={15} />
        </button>
      </div>
      <div className="nav-group">
        {model.lists.map((list) => (
          <ListItem key={list.id} list={list} route={route} model={model} />
        ))}
        {adding && <NewList colorIndex={model.lists.length} onDone={() => setAdding(false)} />}
        {model.lists.length === 0 && !adding && (
          <button type="button" className="nav-item" style={{ border: 0, background: 'transparent', color: 'var(--ink-3)' }} onClick={() => setAdding(true)}>
            <Plus size={16} /> <span className="label" style={{ textAlign: 'left' }}>Add a list like “Buy”</span>
          </button>
        )}
      </div>

      <div className="sidebar-foot">
        <a className="nav-item" href="#/history" aria-current={route.kind === 'history' ? 'page' : undefined}>
          <History size={18} className="icon-history" />
          <span className="label">History</span>
        </a>
        <button type="button" className="nav-item" style={{ border: 0, background: 'transparent' }} onClick={onShowHelp}>
          <Keyboard size={18} className="icon-history" />
          <span className="label" style={{ textAlign: 'left' }}>Keyboard shortcuts</span>
          <kbd>?</kbd>
        </button>
        <button type="button" className="nav-item" style={{ border: 0, background: 'transparent' }} onClick={onLogout}>
          <LogOut size={18} className="icon-history" />
          <span className="label" style={{ textAlign: 'left' }}>Sign out</span>
        </button>
      </div>
    </nav>
  );
};
