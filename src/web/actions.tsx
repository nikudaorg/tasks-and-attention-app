import { useMutation } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { CARD_DEFAULT, cardIdOf, type BoardItem, type TaskId } from '../domain/index.ts';
import { invalidateAll, isUnauthorized, queryClient, trpc } from './client.ts';

/** Shows a board change right away; the server's answer replaces it when the data is next fetched. */
export const patchBoard = (update: (items: readonly BoardItem[]) => readonly BoardItem[]): void => {
  queryClient.setQueryData(trpc.state.queryKey(), (old) => (old === undefined ? old : { ...old, board: [...update(old.board)] }));
};

/** Puts a task's card at `at` (its top left corner), or moves it there when it is on the board already, on top of the rest. */
export const placeOnBoard = (actions: Actions, taskId: TaskId, at: { readonly x: number; readonly y: number }): void => {
  const place = { taskId, x: Math.round(at.x), y: Math.round(at.y) };
  const id = cardIdOf(taskId);
  patchBoard((all) => {
    const z = Math.max(0, ...all.map((i) => i.z)) + 1;
    return all.some((i) => i.id === id)
      ? all.map((i) => (i.id === id ? { ...i, x: place.x, y: place.y, z } : i))
      : [...all, { id, kind: 'card', taskId, x: place.x, y: place.y, z, ...CARD_DEFAULT }];
  });
  actions.placeTask.mutate(place);
};

type Toast = { readonly id: number; readonly tone: 'info' | 'error'; readonly text: string };

const ToastContext = createContext<(tone: Toast['tone'], text: string) => void>(() => {
  throw new Error('ToastProvider is missing');
});

export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const [toast, setToast] = useState<Toast | null>(null);
  const show = useCallback((tone: Toast['tone'], text: string) => setToast({ id: Date.now(), tone, text }), []);
  useEffect(() => {
    if (toast === null) return;
    const timer = setTimeout(() => setToast(null), toast.tone === 'error' ? 6000 : 3000);
    return () => clearTimeout(timer);
  }, [toast]);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast !== null && (
        <div key={toast.id} className={`toast ${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'}>
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)}>Dismiss</button>
        </div>
      )}
    </ToastContext.Provider>
  );
};

export const useToast = () => useContext(ToastContext);

/** Every mutation the UI performs. Each refreshes all data on success and reports failures in a toast. */
const useCreateActions = () => {
  const toast = useToast();
  const handlers = {
    onSuccess: () => invalidateAll(),
    onError: (error: { message: string }) => {
      if (isUnauthorized(error)) toast('error', 'That change was not saved, because your token no longer works.');
      else toast('error', error.message);
    },
  };
  // The board shows its changes before the server has them, so a failed one has to be taken back.
  const boardHandlers = {
    ...handlers,
    onError: (error: { message: string }) => {
      handlers.onError(error);
      void invalidateAll();
    },
  };
  return {
    createTask: useMutation(trpc.createTask.mutationOptions(handlers)),
    addNextStep: useMutation(trpc.addNextStep.mutationOptions(handlers)),
    updateTask: useMutation(trpc.updateTask.mutationOptions(handlers)),
    completeTask: useMutation(trpc.completeTask.mutationOptions(handlers)),
    completeThenAdd: useMutation(trpc.completeThenAdd.mutationOptions(handlers)),
    reopenTask: useMutation(trpc.reopenTask.mutationOptions(handlers)),
    setWaiting: useMutation(trpc.setWaiting.mutationOptions(handlers)),
    setLater: useMutation(trpc.setLater.mutationOptions(handlers)),
    setMaybe: useMutation(trpc.setMaybe.mutationOptions(handlers)),
    archiveTask: useMutation(trpc.archiveTask.mutationOptions(handlers)),
    markReviewed: useMutation(trpc.markReviewed.mutationOptions(handlers)),
    deleteTask: useMutation(trpc.deleteTask.mutationOptions(handlers)),
    createList: useMutation(trpc.createList.mutationOptions(handlers)),
    updateList: useMutation(trpc.updateList.mutationOptions(handlers)),
    deleteList: useMutation(trpc.deleteList.mutationOptions(handlers)),
    placeTask: useMutation(trpc.placeTask.mutationOptions(boardHandlers)),
    createBoardTask: useMutation(trpc.createBoardTask.mutationOptions(boardHandlers)),
    addBoardItem: useMutation(trpc.addBoardItem.mutationOptions(boardHandlers)),
    pasteBoardItems: useMutation(trpc.pasteBoardItems.mutationOptions(boardHandlers)),
    moveBoardItems: useMutation(trpc.moveBoardItems.mutationOptions(boardHandlers)),
    resizeBoardItem: useMutation(trpc.resizeBoardItem.mutationOptions(boardHandlers)),
    editBoardText: useMutation(trpc.editBoardText.mutationOptions(boardHandlers)),
    removeBoardItems: useMutation(trpc.removeBoardItems.mutationOptions(boardHandlers)),
    removeFinishedFromBoard: useMutation(trpc.removeFinishedFromBoard.mutationOptions(boardHandlers)),
    restore: useMutation(trpc.restore.mutationOptions(handlers)),
    undo: useMutation(
      trpc.undo.mutationOptions({
        ...handlers,
        onSuccess: (result) => {
          toast('info', result.summary);
          return invalidateAll();
        },
      }),
    ),
  };
};

export type Actions = ReturnType<typeof useCreateActions>;

const ActionsContext = createContext<Actions | null>(null);

/** Creates the mutations once for the whole app instead of once per row. */
export const ActionsProvider = ({ children }: { children: ReactNode }) => (
  <ActionsContext.Provider value={useCreateActions()}>{children}</ActionsContext.Provider>
);

export const useActions = (): Actions => {
  const actions = useContext(ActionsContext);
  if (actions === null) throw new Error('ActionsProvider is missing');
  return actions;
};
