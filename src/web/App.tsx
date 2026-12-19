import { useQuery } from '@tanstack/react-query';
import { Check, Menu } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { homeView, isSettled, TITLE_MAX, type TaskId, type ViewClock } from '../domain/index.ts';
import { ClockProvider, useClock } from './clock.tsx';
import { ActionsProvider, useActions, useToast } from './actions.tsx';
import { session, trpc } from './client.ts';
import type { Session } from './session.ts';
import { ListDragging } from './dragging.tsx';
import { HistoryView } from './HistoryView.tsx';
import { buildModel, doneWithinDay, inViewOf, routeHref, useRoute, type Route } from './model.ts';
import { Sidebar } from './Sidebar.tsx';
import { BoardPage, type BoardKeys } from './BoardPage.tsx';
import { QUICK_ADD_ID, TaskPage, type Expanded } from './TaskPage.tsx';
import type { EditorIntent } from './TaskEditor.tsx';
import { ShortcutHelp } from './ShortcutHelp.tsx';
import { shortcuts, useShortcuts, type ShortcutId } from './shortcuts.ts';
import { useClickOutside } from './clickOutside.ts';
import { UnblockedProvider, useUnblocked } from './unblocked.ts';
import type { TaskView } from '../service/index.ts';

type LoginProblem = 'wrongToken' | 'tokenRejected' | 'noAnswer';

const loginProblems: Record<LoginProblem, string> = {
  wrongToken: 'That token is wrong. Check API_TOKEN on the server.',
  tokenRejected: 'Your saved token no longer works. It may have been changed on the server. Sign in with the new one.',
  noAnswer: 'Could not check the token because the server did not answer properly. Try again in a moment.',
};

const Login = ({ reason }: { reason: Extract<Session, { kind: 'signedOut' }>['reason'] }) => {
  const [token, setToken] = useState('');
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<LoginProblem | null>(reason === 'tokenRejected' ? reason : null);
  const input = useRef<HTMLInputElement>(null);

  const submit = async () => {
    if (checking) return;
    setChecking(true);
    setProblem(null);
    const result = await session.signIn(token.trim());
    if (result.kind === 'ok') return;
    setChecking(false);
    setProblem(result.kind);
    input.current?.select();
  };

  return (
    <div className="login">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <span className="brand-mark" style={{ width: 32, height: 32, borderRadius: 8 }}><Check size={18} strokeWidth={3} /></span>
        <h1>Sign in</h1>
        <p>Paste the API token from the server’s <code>.env</code> file.</p>
        <input
          ref={input}
          autoFocus
          className="text-input"
          type="password"
          aria-label="API token"
          aria-invalid={problem === 'wrongToken'}
          aria-describedby="login-problem"
          placeholder="API token"
          value={token}
          onChange={(e) => {
            setToken(e.target.value);
            setProblem(null);
          }}
        />
        {problem !== null && <span id="login-problem" className="error" role="alert">{loginProblems[problem]}</span>}
        <button type="submit" className="primary-button" disabled={checking || token.trim() === ''}>{checking ? 'Checking…' : 'Sign in'}</button>
      </form>
    </div>
  );
};

/** A stand-in title, selected for typing over as soon as the new task opens. */
const followUpTitle = (title: string): string => `Next after: ${title}`.slice(0, TITLE_MAX);

/** Whether the task is shown on the page for `route`. */
const visibleOn = (route: Route, view: TaskView, clock: ViewClock): boolean => {
  switch (route.kind) {
    case 'list':
      return view.task.listId === route.id;
    case 'view':
      return inViewOf(route.view, clock)(view) || (route.view === 'next' && doneWithinDay(view, clock.now));
    case 'board':
    case 'history':
      return false;
  }
};

const visibleTaskIds = (): TaskId[] =>
  [...document.querySelectorAll<HTMLElement>('.main [data-task-id]')].map((el) => el.dataset['taskId'] as TaskId);

const Workspace = () => {
  const route = useRoute();
  const clock = useClock();
  const actions = useActions();
  const toast = useToast();
  const state = useQuery(trpc.state.queryOptions());
  const model = useMemo(() => (state.data === undefined ? null : buildModel(state.data.tasks, state.data.lists, state.data.board)), [state.data]);
  const [expanded, setExpanded] = useState<Expanded | null>(null);
  const [selectedId, setSelectedId] = useState<TaskId | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const nonce = useRef(0);
  const boardKeys = useRef<BoardKeys>({});
  const lastIndex = useRef(0);
  /** A task we are navigating to; it is not on screen until the route changes. */
  const jumpingTo = useRef<TaskId | null>(null);
  /** A task just added by “done, then”: its editor stays open when its state, and so its page, changes. */
  const justAdded = useRef<TaskId | null>(null);

  // Keep the selection on screen: when the selected task leaves the view (done, now waiting,
  // another page), select whatever now sits where it was.
  const routeKey = routeHref(route);
  const unblocked = useUnblocked(model?.byId ?? null, routeKey, visibleTaskIds);
  const lastRouteKey = useRef(routeKey);
  const watched = useRef<{ readonly id: TaskId; readonly done: boolean } | null>(null);
  useEffect(() => {
    const ids = visibleTaskIds();
    const isDone = (id: TaskId) => model?.byId.get(id)?.status.kind === 'done';
    // Finishing a task moves it to the bottom of its list; the selection stays up here, on the next thing to do.
    const justDone = selectedId !== null && watched.current?.id === selectedId && !watched.current.done && isDone(selectedId);
    watched.current = selectedId === null ? null : { id: selectedId, done: isDone(selectedId) };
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
    if (selectedId !== null && ids.includes(selectedId) && !justDone) {
      lastIndex.current = ids.indexOf(selectedId);
      document.querySelector(`.main [data-task-id="${selectedId}"]`)?.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (expanded !== null && (!ids.includes(expanded.id) || (justDone && expanded.id === selectedId))) {
      const moved = model?.byId.get(expanded.id);
      if (moved !== undefined && moved.task.id === justAdded.current && !isSettled(moved.status.kind)) {
        jumpingTo.current = moved.task.id;
        location.hash = routeHref({ kind: 'view', view: homeView(moved.status) });
        return;
      }
      setExpanded(null);
    }
    if (selectedId === null) return;
    const fromHere = [...ids.slice(lastIndex.current), ...ids.slice(0, lastIndex.current).reverse()];
    setSelectedId((justDone ? fromHere.find((id) => !isDone(id)) : fromHere[0]) ?? null);
  }, [model, routeKey, selectedId, expanded]);

  const open = (id: TaskId, intent: EditorIntent = 'none') => {
    nonce.current += 1;
    setSelectedId(id);
    setExpanded({ id, focus: { intent, nonce: nonce.current } });
  };

  const closeEditor = () => {
    justAdded.current = null;
    setExpanded(null);
  };

  /** Closes the task's editor for someone using the mouse, unless the same click opened another one. */
  const leaveTask = (id: TaskId) => {
    if (justAdded.current === id) justAdded.current = null;
    setExpanded((current) => (current?.id === id ? null : current));
    setSelectedId((current) => (current === id ? null : current));
  };

  // The selection is the keyboard's cursor: a click anywhere else puts it away. An open editor sees to itself.
  useClickOutside(
    selectedId !== null && expanded === null,
    (target) => target.closest(`[data-task-id="${selectedId}"]`) !== null,
    () => selectedId !== null && leaveTask(selectedId),
  );

  // A button pressed with the mouse gives the focus back, so the next key goes to the app and not to that button.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const { activeElement } = document;
      if (e.detail > 0 && activeElement instanceof HTMLElement && activeElement.closest('button, a') !== null) activeElement.blur();
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  const openTask = (id: TaskId) => {
    const view = model?.byId.get(id);
    if (view === undefined) return;
    open(id);
    if (!visibleOn(route, view, clock.view)) {
      jumpingTo.current = id;
      location.hash = routeHref({ kind: 'view', view: homeView(view.status) });
    }
  };

  /** Completes the task, adds the one that follows it, and opens that for editing. */
  const doneThen = ({ task, status }: TaskView) => {
    if (isSettled(status.kind)) return toast('info', 'This task is already done or archived.');
    if (actions.completeThenAdd.isPending) return;
    actions.completeThenAdd.mutate(
      { id: task.id, title: followUpTitle(task.title) },
      {
        onSuccess: (added) => {
          jumpingTo.current = added.id;
          justAdded.current = added.id;
          open(added.id, 'title');
          // The new task starts out ready to do, so it is on Next and on its list's page, wherever we are.
          const here = route.kind === 'list' ? route.id === added.listId : route.kind === 'view' && route.view === 'next';
          if (!here) location.hash = routeHref({ kind: 'view', view: 'next' });
        },
      },
    );
  };

  /** On the board, the follow-up gets a card under the finished one instead of a trip to Next. */
  const doneThenOnBoard = ({ task, status }: TaskView, placed: (added: TaskId) => void) => {
    if (isSettled(status.kind)) return toast('info', 'This task is already done or archived.');
    if (actions.completeThenAdd.isPending) return;
    actions.completeThenAdd.mutate({ id: task.id, title: followUpTitle(task.title) }, { onSuccess: (added) => placed(added.id) });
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
    else if (expanded !== null) closeEditor();
    else setSelectedId(null);
  };

  const everywhere = {
    help: () => setHelpOpen(true),
    undo: () => actions.undo.mutate(),
    goFocus: go({ kind: 'view', view: 'focus' }),
    goNext: go({ kind: 'view', view: 'next' }),
    goLater: go({ kind: 'view', view: 'later' }),
    goWaiting: go({ kind: 'view', view: 'waiting' }),
    goBlocked: go({ kind: 'view', view: 'blocked' }),
    goScheduled: go({ kind: 'view', view: 'scheduled' }),
    goMaybe: go({ kind: 'view', view: 'maybe' }),
    goDone: go({ kind: 'view', view: 'done' }),
    goArchive: go({ kind: 'view', view: 'archive' }),
    goBoard: go({ kind: 'board' }),
    goHistory: go({ kind: 'history' }),
  } satisfies Partial<Record<ShortcutId, () => void>>;

  /** The board owns its keys; they are looked up when pressed, since the board sets them as it renders. */
  const onBoard = Object.fromEntries(
    shortcuts.filter((s) => s.group === 'Board' && !('browser' in s)).map((s) => [s.id, () => boardKeys.current[s.id]?.()]),
  ) as Partial<Record<ShortcutId, () => void>>;

  useShortcuts(
    helpOpen
      ? { help: () => setHelpOpen(false), close }
      : route.kind === 'board'
        ? { ...everywhere, ...onBoard }
        : {
          ...everywhere,
          newTask,
          goFocus: go({ kind: 'view', view: 'focus' }),
          goNext: go({ kind: 'view', view: 'next' }),
          goLater: go({ kind: 'view', view: 'later' }),
          goWaiting: go({ kind: 'view', view: 'waiting' }),
          goBlocked: go({ kind: 'view', view: 'blocked' }),
          goScheduled: go({ kind: 'view', view: 'scheduled' }),
          goMaybe: go({ kind: 'view', view: 'maybe' }),
          goDone: go({ kind: 'view', view: 'done' }),
          goArchive: go({ kind: 'view', view: 'archive' }),
          down: move(1),
          up: move(-1),
          close,
          open: onSelected((v) => (expanded?.id === v.task.id ? closeEditor() : open(v.task.id))),
          complete: onSelected((v) =>
            (v.status.kind === 'done' ? actions.reopenTask : actions.completeTask).mutate({ id: v.task.id }),
          ),
          doneThen: onSelected(doneThen),
          star: onSelected((v) => actions.updateTask.mutate({ id: v.task.id, focused: !v.task.focused })),
          reviewed: onSelected((v) =>
            v.task.state.kind === 'waiting'
              ? actions.markReviewed.mutate({ id: v.task.id })
              : toast('info', 'Only waiting tasks ask about themselves. Press W to mark this one as waiting.'),
          ),
          later: onSelected((v) => actions.setLater.mutate({ id: v.task.id })),
          waiting: onSelected((v) => open(v.task.id, 'waiting')),
          maybe: onSelected((v) => open(v.task.id, 'maybe')),
          archive: onSelected((v) =>
            (v.status.kind === 'archived' ? actions.reopenTask : actions.archiveTask).mutate({ id: v.task.id }),
          ),
          putInNext: onSelected((v) =>
            v.status.kind === 'scheduled'
              ? toast('info', 'This is planned for later. Press D to change or clear its time.')
              : actions.reopenTask.mutate({ id: v.task.id }),
          ),
          schedule: onSelected((v) => open(v.task.id, 'when')),
          blocker: onSelected((v) => open(v.task.id, 'blocker')),
          then: onSelected((v) => open(v.task.id, 'then')),
          list: onSelected((v) => open(v.task.id, 'list')),
          edit: onSelected((v) => open(v.task.id, 'title')),
          delete: onSelected((v) => open(v.task.id, 'delete')),
          saveClose: () => {
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            closeEditor();
          },
        },
  );

  if (model === null) {
    return <div className="empty">{state.isError ? `Could not load your tasks: ${state.error.message}` : 'Loading…'}</div>;
  }

  return (
    <ListDragging model={model}>
      <div className={`shell${menuOpen ? ' menu-open' : ''}`}>
        <Sidebar route={route} model={model} onNavigate={() => setMenuOpen(false)} onLogout={session.signOut} onShowHelp={() => setHelpOpen(true)} />
        {menuOpen && <div className="scrim" onClick={() => setMenuOpen(false)} />}
        <main className={`main${route.kind === 'board' ? ' is-board' : ''}`}>
          {route.kind === 'board' ? (
            <BoardPage model={model} keys={boardKeys} onMenu={() => setMenuOpen(true)} onDoneThen={doneThenOnBoard} onOpenTask={openTask} />
          ) : (
          <div className="main-inner">
            <button type="button" className="icon-button menu-toggle" aria-label="Open menu" onClick={() => setMenuOpen(true)} style={{ marginBottom: 8 }}>
              <Menu size={18} />
            </button>
            {route.kind === 'history' ? (
              <HistoryView model={model} />
            ) : (
              <UnblockedProvider value={unblocked}>
                <TaskPage
                  route={route}
                  model={model}
                  expanded={expanded}
                  selectedId={selectedId}
                  onOpen={(id) => (expanded?.id === id ? closeEditor() : open(id))}
                  onDoneThen={doneThen}
                  onReschedule={(id) => open(id, 'when')}
                  onClose={closeEditor}
                  onLeave={leaveTask}
                  onOpenTask={openTask}
                />
              </UnblockedProvider>
            )}
          </div>
          )}
        </main>
        {helpOpen && <ShortcutHelp onClose={() => setHelpOpen(false)} />}
      </div>
    </ListDragging>
  );
};

export const App = () => {
  const current = useSyncExternalStore(session.subscribe, session.current);
  if (current.kind === 'signedOut') return <Login reason={current.reason} />;
  return (
    <ActionsProvider>
      <ClockProvider>
        <Workspace />
      </ClockProvider>
    </ActionsProvider>
  );
};
