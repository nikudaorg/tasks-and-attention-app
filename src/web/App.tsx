import { useQuery } from '@tanstack/react-query';
import { Check, Menu } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TaskId, ViewClock } from '../domain/index.ts';
import { ClockProvider, useClock } from './clock.tsx';
import { ActionsProvider, useActions, useToast } from './actions.tsx';
import { isUnauthorized, queryClient, tokenStore, trpc } from './client.ts';
import { HistoryView } from './HistoryView.tsx';
import { buildModel, inViewOf, routeHref, useRoute, type Route } from './model.ts';
import { Sidebar } from './Sidebar.tsx';
import { QUICK_ADD_ID, TaskPage, type Expanded } from './TaskPage.tsx';
import type { EditorIntent } from './TaskEditor.tsx';
import { ShortcutHelp } from './ShortcutHelp.tsx';
import { useShortcuts } from './shortcuts.ts';
import type { TaskView } from '../service/index.ts';

const Login = ({ onSignedIn, failed }: { onSignedIn: () => void; failed: boolean }) => {
  const [token, setToken] = useState('');
  return (
    <div className="login">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          tokenStore.write(token.trim());
          onSignedIn();
        }}
      >
        <span className="brand-mark" style={{ width: 32, height: 32, borderRadius: 8 }}><Check size={18} strokeWidth={3} /></span>
        <h1>Sign in</h1>
        <p>Paste the API token from the server’s <code>.env</code> file.</p>
        <input
          autoFocus
          className="text-input"
          type="password"
          aria-label="API token"
          placeholder="API token"
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
        {failed && <span className="error" role="alert">That token was not accepted. Check API_TOKEN on the server.</span>}
        <button type="submit" className="primary-button" disabled={token.trim() === ''}>Sign in</button>
      </form>
    </div>
  );
};

/** Whether the task is shown on the page for `route`. */
const visibleOn = (route: Route, view: TaskView, clock: ViewClock): boolean => {
  switch (route.kind) {
    case 'list':
      return view.task.listId === route.id;
    case 'view':
      return inViewOf(route.view, clock)(view);
    case 'history':
      return false;
  }
};

const visibleTaskIds = (): TaskId[] =>
  [...document.querySelectorAll<HTMLElement>('.main [data-task-id]')].map((el) => el.dataset['taskId'] as TaskId);

const Workspace = ({ onLogout }: { onLogout: () => void }) => {
  const route = useRoute();
  const clock = useClock();
  const actions = useActions();
  const toast = useToast();
  const state = useQuery(trpc.state.queryOptions());
  const model = useMemo(() => (state.data === undefined ? null : buildModel(state.data.tasks, state.data.lists)), [state.data]);
  const [expanded, setExpanded] = useState<Expanded | null>(null);
  const [selectedId, setSelectedId] = useState<TaskId | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const nonce = useRef(0);
  const lastIndex = useRef(0);
  /** A task we are navigating to; it is not on screen until the route changes. */
  const jumpingTo = useRef<TaskId | null>(null);

  useEffect(() => {
    if (isUnauthorized(state.error)) onLogout();
  }, [state.error, onLogout]);

  // Keep the selection on screen: when the selected task leaves the view (done, now waiting,
  // another page), select whatever now sits where it was.
  const routeKey = routeHref(route);
  const lastRouteKey = useRef(routeKey);
  useEffect(() => {
    const ids = visibleTaskIds();
    const changedPage = lastRouteKey.current !== routeKey;
    lastRouteKey.current = routeKey;
    if (changedPage && jumpingTo.current === null) {
      setSelectedId(null);
      setExpanded(null);
      return;
    }
    if (jumpingTo.current !== null) {
      if (!ids.includes(jumpingTo.current)) return;
      jumpingTo.current = null;
    }
    if (selectedId !== null && ids.includes(selectedId)) {
      lastIndex.current = ids.indexOf(selectedId);
      document.querySelector(`.main [data-task-id="${selectedId}"]`)?.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (expanded !== null && !ids.includes(expanded.id)) setExpanded(null);
    if (selectedId !== null) setSelectedId(ids[Math.min(lastIndex.current, ids.length - 1)] ?? null);
  }, [model, routeKey, selectedId, expanded]);

  const open = (id: TaskId, intent: EditorIntent = 'none') => {
    nonce.current += 1;
    setSelectedId(id);
    setExpanded({ id, focus: { intent, nonce: nonce.current } });
  };

  const openTask = (id: TaskId) => {
    const view = model?.byId.get(id);
    if (view === undefined) return;
    open(id);
    if (!visibleOn(route, view, clock.view)) {
      jumpingTo.current = id;
      location.hash = routeHref({ kind: 'view', view: view.status.kind });
    }
  };

  const selected = (): TaskView | undefined =>
    selectedId !== null && visibleTaskIds().includes(selectedId) ? model?.byId.get(selectedId) : undefined;

  /** Runs `run` on the selected task, selecting the first task first if nothing is selected. */
  const onSelected = (run: (view: TaskView) => void) => () => {
    const view = selected() ?? model?.byId.get(visibleTaskIds()[0] as TaskId);
    if (view === undefined) return;
    setSelectedId(view.task.id);
    run(view);
  };

  const move = (delta: 1 | -1) => () => {
    const ids = visibleTaskIds();
    if (ids.length === 0) return;
    const at = selectedId === null ? -1 : ids.indexOf(selectedId);
    const next = at === -1 ? (delta > 0 ? ids[0] : ids.at(-1)) : ids[Math.min(Math.max(at + delta, 0), ids.length - 1)];
    if (next === undefined) return;
    if (expanded !== null) open(next);
    else setSelectedId(next);
  };

  const go = (target: Route) => () => {
    location.hash = routeHref(target);
  };

  const newTask = () => {
    const focusQuickAdd = () => document.getElementById(QUICK_ADD_ID)?.focus();
    if (document.getElementById(QUICK_ADD_ID) !== null) return focusQuickAdd();
    location.hash = routeHref({ kind: 'view', view: 'next' });
    setTimeout(focusQuickAdd, 50);
  };

  const close = () => {
    if (helpOpen) setHelpOpen(false);
    else if (expanded !== null) setExpanded(null);
    else setSelectedId(null);
  };

  useShortcuts(
    helpOpen
      ? { help: () => setHelpOpen(false), close }
      : {
          help: () => setHelpOpen(true),
          newTask,
          undo: () => actions.undo.mutate(),
          goFocus: go({ kind: 'view', view: 'focus' }),
          goNext: go({ kind: 'view', view: 'next' }),
          goWaiting: go({ kind: 'view', view: 'waiting' }),
          goBlocked: go({ kind: 'view', view: 'blocked' }),
          goDone: go({ kind: 'view', view: 'done' }),
          goHistory: go({ kind: 'history' }),
          down: move(1),
          up: move(-1),
          close,
          open: onSelected((v) => (expanded?.id === v.task.id ? setExpanded(null) : open(v.task.id))),
          complete: onSelected((v) =>
            (v.status.kind === 'done' ? actions.reopenTask : actions.completeTask).mutate({ id: v.task.id }),
          ),
          star: onSelected((v) => actions.updateTask.mutate({ id: v.task.id, focused: !v.task.focused })),
          reviewed: onSelected((v) =>
            v.task.state.kind === 'waiting'
              ? actions.markReviewed.mutate({ id: v.task.id })
              : toast('info', 'Only waiting tasks have reviews. Press W to mark this one as waiting.'),
          ),
          waiting: onSelected((v) => open(v.task.id, 'waiting')),
          schedule: onSelected((v) => open(v.task.id, 'when')),
          blocker: onSelected((v) => open(v.task.id, 'blocker')),
          then: onSelected((v) => open(v.task.id, 'then')),
          list: onSelected((v) => open(v.task.id, 'list')),
          edit: onSelected((v) => open(v.task.id, 'title')),
          delete: onSelected((v) => open(v.task.id, 'delete')),
          saveClose: () => {
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            setExpanded(null);
          },
        },
  );

  if (model === null) {
    return <div className="empty">{state.isError ? `Could not load your tasks: ${state.error.message}` : 'Loading…'}</div>;
  }

  return (
    <div className={`shell${menuOpen ? ' menu-open' : ''}`}>
      <Sidebar route={route} model={model} onNavigate={() => setMenuOpen(false)} onLogout={onLogout} onShowHelp={() => setHelpOpen(true)} />
      {menuOpen && <div className="scrim" onClick={() => setMenuOpen(false)} />}
      <main className="main">
        <div className="main-inner">
          <button type="button" className="icon-button menu-toggle" aria-label="Open menu" onClick={() => setMenuOpen(true)} style={{ marginBottom: 8 }}>
            <Menu size={18} />
          </button>
          {route.kind === 'history' ? (
            <HistoryView model={model} />
          ) : (
            <TaskPage
              route={route}
              model={model}
              expanded={expanded}
              selectedId={selectedId}
              onOpen={(id) => (expanded?.id === id ? setExpanded(null) : open(id))}
              onReschedule={(id) => open(id, 'when')}
              onClose={() => setExpanded(null)}
              onOpenTask={openTask}
            />
          )}
        </div>
      </main>
      {helpOpen && <ShortcutHelp onClose={() => setHelpOpen(false)} />}
    </div>
  );
};

export const App = () => {
  const [signedIn, setSignedIn] = useState(() => tokenStore.read() !== null);
  const [failed, setFailed] = useState(false);
  const logout = useMemo(
    () => () => {
      setFailed(tokenStore.read() !== null);
      tokenStore.clear();
      queryClient.clear();
      setSignedIn(false);
    },
    [],
  );
  if (!signedIn) return <Login failed={failed} onSignedIn={() => { setFailed(false); setSignedIn(true); }} />;
  return (
    <ActionsProvider>
      <ClockProvider>
        <Workspace onLogout={logout} />
      </ClockProvider>
    </ActionsProvider>
  );
};
