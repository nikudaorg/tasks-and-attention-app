import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { TaskId } from '../domain/index.ts';
import type { TaskView } from '../service/index.ts';

type ById = ReadonlyMap<TaskId, Pick<TaskView, 'status'>>;

/** Tasks that went from blocked to next because one of their blockers was done. */
export const newlyUnblocked = (before: ById, after: ById): readonly TaskId[] =>
  [...after].flatMap(([id, { status }]) => {
    const old = before.get(id)?.status;
    if (status.kind !== 'next' || old?.kind !== 'blocked') return [];
    return old.by.some((blocker) => after.get(blocker)?.status.kind === 'done') ? [id] : [];
  });

/** How long a task must be on screen to count as seen, so a page the app leaves by itself doesn't use up the badge. */
const SEEN_AFTER_MS = 800;

/**
 * Tasks to badge as just unblocked. A task keeps its badge until you leave the first page you saw it on;
 * until then it waits, wherever you go.
 */
export const useUnblocked = (byId: ById | null, pageKey: string, visibleIds: () => readonly TaskId[]): ReadonlySet<TaskId> => {
  const [fresh, setFresh] = useState<ReadonlySet<TaskId>>(new Set());
  const previous = useRef(byId);
  const seen = useRef(new Set<TaskId>());
  const lastPage = useRef(pageKey);

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = byId;
    if (before === null || byId === null || before === byId) return;
    const added = newlyUnblocked(before, byId);
    // A task can be blocked again (an undo) or finished; its badge goes, and may be earned anew.
    setFresh((ids) => {
      const next = new Set([...ids, ...added].filter((id) => byId.get(id)?.status.kind === 'next'));
      return next.size === ids.size && [...next].every((id) => ids.has(id)) ? ids : next;
    });
    for (const id of added) seen.current.delete(id);
  }, [byId]);

  useLayoutEffect(() => {
    if (lastPage.current === pageKey) return;
    lastPage.current = pageKey;
    const used = seen.current;
    seen.current = new Set();
    if (used.size > 0) setFresh((ids) => new Set([...ids].filter((id) => !used.has(id))));
  }, [pageKey]);

  useEffect(() => {
    if (fresh.size === 0) return;
    const timer = setTimeout(() => {
      for (const id of visibleIds()) if (fresh.has(id)) seen.current.add(id);
    }, SEEN_AFTER_MS);
    return () => clearTimeout(timer);
  }, [fresh, byId, pageKey]);

  return fresh;
};

const UnblockedContext = createContext<ReadonlySet<TaskId>>(new Set());

export const UnblockedProvider = UnblockedContext.Provider;

export const useIsUnblocked = (id: TaskId): boolean => useContext(UnblockedContext).has(id);
