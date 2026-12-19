import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import {
  after,
  boardItemSchema,
  CARD_DEFAULT,
  cardIdOf,
  deriveStatus,
  dependentsOf,
  diffSnapshots,
  isSettled,
  rewind,
  systemTimeZone,
  toTimestamp,
  wouldCycle,
  type BoardItem,
  type BoardItemId,
  type ChangeSource,
  type List,
  type ListId,
  type Interval,
  type Snapshot,
  type Task,
  type TaskId,
  type TaskState,
  type TaskStatus,
  type TimeZone,
  type Timestamp,
} from '../domain/index.ts';
import type { Draft, Step, Store } from '../store/index.ts';
import type {
  addBoardItemInput,
  boardItemIdsInput,
  createBoardTaskInput,
  editBoardTextInput,
  moveBoardItemsInput,
  pasteBoardItemsInput,
  placeTaskInput,
  resizeBoardItemInput,
  addNextStepInput,
  completeThenAddInput,
  createListInput,
  CreateTaskInput,
  changePageInput,
  restoreInput,
  SetMaybeInput,
  SetWaitingInput,
  updateListInput,
  UpdateTaskInput,
} from './inputs.ts';

export type TaskView = {
  readonly task: Task;
  readonly status: TaskStatus;
  /** Tasks that list this one among their blockers. */
  readonly blocks: readonly TaskId[];
};

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

const sameInterval = (a: Interval, b: Interval): boolean => a.count === b.count && a.unit === b.unit;

const quote = (title: string): string => `“${title}”`;

const commit = <V>(summary: string, value: V) => ({ kind: 'commit', summary, value }) as const;
const abort = <E>(error: E) => ({ kind: 'abort', error }) as const;

const getTask = (draft: Draft, id: TaskId) => {
  const task = draft.tasks.get(id);
  return task === undefined ? abort({ kind: 'taskNotFound', id } as const) : ({ kind: 'found', task } as const);
};

const getList = (draft: Draft, id: ListId) => {
  const list = draft.lists.get(id);
  return list === undefined ? abort({ kind: 'listNotFound', id } as const) : ({ kind: 'found', list } as const);
};

/** Validates a full blocker set for `taskId` against the draft; returns it deduplicated. */
const checkBlockers = (draft: Draft, taskId: TaskId, blockedBy: readonly TaskId[]) => {
  const unique = [...new Set(blockedBy)];
  for (const blockerId of unique) {
    if (blockerId === taskId) return abort({ kind: 'cannotBlockItself', id: taskId } as const);
    if (!draft.tasks.has(blockerId)) return abort({ kind: 'taskNotFound', id: blockerId } as const);
    if (wouldCycle(taskId, blockerId, draft.tasks)) {
      const blockerTitle = (draft.tasks.get(blockerId) as Task).title;
      return abort({ kind: 'dependencyCycle', taskId, blockerId, blockerTitle } as const);
    }
  }
  return { kind: 'valid', blockedBy: unique } as const;
};

/** What an update did, for the history. Single-field edits get their own wording. */
const describeUpdate = (draft: Draft, input: UpdateTaskInput, next: Task): string => {
  const only = (field: keyof UpdateTaskInput) => Object.keys(input).every((key) => key === 'id' || key === field);
  const title = quote(next.title);
  if (only('schedule')) return next.schedule === null ? `Unscheduled ${title}` : `Scheduled ${title}`;
  if (only('listId')) {
    const list = next.listId === null ? undefined : draft.lists.get(next.listId);
    return list === undefined ? `Took ${title} out of its list` : `Moved ${title} to list ${quote(list.name)}`;
  }
  return `Edited ${title}`;
};

const getItem = (draft: Draft, id: BoardItemId) => {
  const item = draft.boardItems.get(id);
  return item === undefined ? abort({ kind: 'boardItemNotFound', id } as const) : ({ kind: 'found', item } as const);
};

/** Above everything on the board. */
const topZ = (draft: Draft): number => Math.max(0, ...[...draft.boardItems.values()].map((i) => i.z)) + 1;

/** How the history names a board item. */
const describeItem = (draft: Draft, item: BoardItem): string => {
  switch (item.kind) {
    case 'card':
      return quote(draft.tasks.get(item.taskId)?.title ?? 'a task');
    case 'text':
      return quote(item.text.length > 40 ? `${item.text.slice(0, 40)}…` : item.text);
    case 'stroke':
      return 'a drawing';
    case 'shape':
      return `${item.shape === 'arrow' || item.shape === 'ellipse' ? 'an' : 'a'} ${item.shape}`;
  }
};

/** “Moved “Call Bob” on the board” for one item, “Moved 3 things on the board” for several. */
const describeItems = (draft: Draft, items: readonly BoardItem[]): string =>
  items.length === 1 ? describeItem(draft, items[0] as BoardItem) : plural(items.length, 'thing');

export const createService = (store: Store, clock: () => Date) => {
  const now = (): Timestamp => toTimestamp(clock());
  /** The server's own zone stands in until the UI first says where the owner is. */
  const timeZone = (): TimeZone => store.timeZone() ?? systemTimeZone();
  const statusIn = (task: Task, tasks: Snapshot['tasks']): TaskStatus => deriveStatus(task, tasks, now(), timeZone());

  /** Replaces a task with an edited copy, stamping `updatedAt`. */
  const put = (draft: Draft, task: Task, changes: Partial<Omit<Task, 'id' | 'createdAt' | 'updatedAt'>>): Task => {
    const next: Task = { ...task, ...changes, updatedAt: now() };
    draft.tasks.set(task.id, next);
    return next;
  };

  const insertTask = (draft: Draft, input: CreateTaskInput) => {
    if (input.listId !== undefined) {
      const list = getList(draft, input.listId);
      if (list.kind === 'abort') return list;
    }
    const id = randomUUID() as TaskId;
    const blockers = checkBlockers(draft, id, input.blockedBy ?? []);
    if (blockers.kind === 'abort') return blockers;
    const at = now();
    const state: TaskState =
      input.waiting !== undefined
        ? { kind: 'waiting', ...input.waiting }
        : input.maybe !== undefined
          ? { kind: 'maybe', ...input.maybe }
          : { kind: input.later === true ? 'later' : 'open' };
    const task: Task = {
      id,
      title: input.title,
      notes: input.notes ?? '',
      state,
      listId: input.listId ?? null,
      blockedBy: blockers.blockedBy,
      focused: input.focused ?? false,
      schedule: input.schedule ?? null,
      createdAt: at,
      updatedAt: at,
    };
    draft.tasks.set(id, task);
    return { kind: 'inserted', task } as const;
  };

  /** Runs an edit on one existing task. */
  const editTask = <S extends Step<Task, unknown>>(
    source: ChangeSource,
    id: TaskId,
    run: (draft: Draft, task: Task) => S,
  ) =>
    store.transact(source, (draft) => {
      const found = getTask(draft, id);
      return found.kind === 'abort' ? found : run(draft, found.task);
    });

  /** Makes the data look exactly as it did right after `source.toChangeId`, as one new change. */
  const restoreTo = (source: ChangeSource & { toChangeId: number }, summarize: (changed: number) => string) =>
    store.transact(source, (draft, current) => {
      const past = rewind(current, store.changesAfter(source.toChangeId));
      draft.tasks.clear();
      draft.lists.clear();
      for (const [id, task] of past.tasks) draft.tasks.set(id, task);
      for (const [id, list] of past.lists) draft.lists.set(id, list);
      draft.boardItems.clear();
      for (const [id, item] of past.boardItems) draft.boardItems.set(id, item);
      const changed = diffSnapshots(current, past).length;
      const summary = summarize(changed);
      return commit(summary, { changed, summary });
    });

  /** Puts a task's card at (`x`, `y`), making the card if the task has none yet. */
  const placeCard = (draft: Draft, task: Task, x: number, y: number) => {
    const id = cardIdOf(task.id);
    const existing = draft.boardItems.get(id);
    const card: BoardItem =
      existing === undefined
        ? { id, kind: 'card', taskId: task.id, x, y, z: topZ(draft), ...CARD_DEFAULT }
        : { ...existing, x, y, z: topZ(draft) };
    draft.boardItems.set(id, card);
    return { card, moved: existing !== undefined };
  };

  /** A new task like `task`: same title, notes, list, blockers, star and time. A copy of a finished task starts out open. */
  const copyTask = (draft: Draft, task: Task): Task => {
    const at = now();
    const copy: Task = {
      ...task,
      id: randomUUID() as TaskId,
      state: isSettled(task.state.kind) ? { kind: 'open' } : task.state,
      blockedBy: task.blockedBy.filter((id) => draft.tasks.has(id)),
      createdAt: at,
      updatedAt: at,
    };
    draft.tasks.set(copy.id, copy);
    return copy;
  };

  const views = (snapshot: Snapshot): readonly TaskView[] =>
    [...snapshot.tasks.values()].map((task) => ({
      task,
      status: statusIn(task, snapshot.tasks),
      blocks: dependentsOf(task.id, snapshot.tasks),
    }));

  /** Creates an open task that is blocked by `after`, in the same list. */
  const insertAfter = (draft: Draft, after: Task, title: string) =>
    insertTask(draft, {
      title,
      blockedBy: [after.id],
      ...(after.listId === null ? {} : { listId: after.listId }),
    });

  const complete = (draft: Draft, task: Task): Task =>
    put(draft, task, { state: { kind: 'done', completedAt: now() }, focused: false });

  return {
    // ---- queries ----

    tasks: (): readonly TaskView[] => views(store.snapshot()),

    task: (id: TaskId) => {
      const view = views(store.snapshot()).find((v) => v.task.id === id);
      return view === undefined ? ({ kind: 'taskNotFound', id } as const) : ({ kind: 'found', view } as const);
    },

    timeZone,

    /** Days start by the owner's clock, so the UI reports the zone it runs in. */
    seenInTimeZone: (zone: TimeZone): void => store.setTimeZone(zone),

    lists: (): readonly List[] => [...store.snapshot().lists.values()],

    history: (input: z.infer<typeof changePageInput>) => store.changePage(input.cursor ?? null, input.limit),

    // ---- tasks ----

    createTask: (source: ChangeSource, input: CreateTaskInput) =>
      store.transact(source, (draft) => {
        const inserted = insertTask(draft, input);
        return inserted.kind === 'abort' ? inserted : commit(`Created ${quote(inserted.task.title)}`, inserted.task);
      }),

    /** Creates a task that is blocked by `afterId`, in the same list. Builds sequences one step at a time. */
    addNextStep: (source: ChangeSource, input: z.infer<typeof addNextStepInput>) =>
      store.transact(source, (draft) => {
        const after = getTask(draft, input.afterId);
        if (after.kind === 'abort') return after;
        const inserted = insertAfter(draft, after.task, input.title);
        return inserted.kind === 'abort'
          ? inserted
          : commit(`Added ${quote(inserted.task.title)} after ${quote(after.task.title)}`, inserted.task);
      }),

    updateTask: (source: ChangeSource, input: UpdateTaskInput) =>
      editTask(source, input.id, (draft, task) => {
        if (input.listId !== undefined && input.listId !== null) {
          const list = getList(draft, input.listId);
          if (list.kind === 'abort') return list;
        }
        const blockers = input.blockedBy === undefined ? null : checkBlockers(draft, task.id, input.blockedBy);
        if (blockers !== null && blockers.kind === 'abort') return blockers;
        // Starring or scheduling a task that was put off is deciding to do it.
        const decided =
          (task.state.kind === 'maybe' || task.state.kind === 'later' || task.state.kind === 'archived') &&
          (input.focused === true || (input.schedule !== undefined && input.schedule !== null));
        const next = put(draft, task, {
          ...(decided ? { state: { kind: 'open' } } : {}),
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.notes === undefined ? {} : { notes: input.notes }),
          ...(input.listId === undefined ? {} : { listId: input.listId }),
          ...(input.focused === undefined ? {} : { focused: input.focused }),
          ...(input.schedule === undefined ? {} : { schedule: input.schedule }),
          ...(blockers === null ? {} : { blockedBy: blockers.blockedBy }),
        });
        return commit(describeUpdate(draft, input, next), next);
      }),

    completeTask: (source: ChangeSource, id: TaskId) =>
      editTask(source, id, (draft, task) => {
        if (task.state.kind === 'done') return commit('', task);
        return commit(`Completed ${quote(task.title)}`, complete(draft, task));
      }),

    /** Completes a task and adds the one that comes after it, as one change. The new task starts out open. */
    completeThenAdd: (source: ChangeSource, input: z.infer<typeof completeThenAddInput>) =>
      editTask(source, input.id, (draft, task) => {
        if (isSettled(task.state.kind)) return abort({ kind: 'alreadySettled', title: task.title } as const);
        const inserted = insertAfter(draft, task, input.title);
        if (inserted.kind === 'abort') return inserted;
        complete(draft, task);
        return commit(`Completed ${quote(task.title)} and added ${quote(inserted.task.title)} after it`, inserted.task);
      }),

    reopenTask: (source: ChangeSource, id: TaskId) =>
      editTask(source, id, (draft, task) => {
        if (task.state.kind === 'open') return commit('', task);
        const summary =
          task.state.kind === 'maybe'
            ? `Decided to do ${quote(task.title)}`
            : task.state.kind === 'later'
              ? `Moved ${quote(task.title)} to Next`
              : task.state.kind === 'archived'
                ? `Took ${quote(task.title)} out of the archive`
                : `Reopened ${quote(task.title)}`;
        return commit(summary, put(draft, task, { state: { kind: 'open' } }));
      }),

    /** Puts a task off without a date. Later tasks have no star and no time. */
    setLater: (source: ChangeSource, id: TaskId) =>
      editTask(source, id, (draft, task) => {
        if (task.state.kind === 'later') return commit('', task);
        return commit(
          `Moved ${quote(task.title)} to Later`,
          put(draft, task, { state: { kind: 'later' }, focused: false, schedule: null }),
        );
      }),

    /** Puts a task in Maybe, or changes its reminder. Maybe tasks have no star and no time slot. */
    setMaybe: (source: ChangeSource, input: SetMaybeInput) =>
      editTask(source, input.id, (draft, task) => {
        if (task.state.kind === 'maybe' && task.state.remindAt === input.remindAt) return commit('', task);
        const status = statusIn(task, draft.tasks);
        const summary =
          status.kind !== 'maybe'
            ? `Moved ${quote(task.title)} to Maybe`
            : status.reminderDue
              ? `Put ${quote(task.title)} back in Maybe`
              : `Changed the reminder for ${quote(task.title)}`;
        return commit(summary, put(draft, task, { state: { kind: 'maybe', remindAt: input.remindAt }, focused: false, schedule: null }));
      }),

    /** Gives a task up for good. It stays in the Archive, and stops blocking other tasks. */
    archiveTask: (source: ChangeSource, id: TaskId) =>
      editTask(source, id, (draft, task) => {
        if (task.state.kind === 'archived') return commit('', task);
        return commit(
          `Archived ${quote(task.title)}`,
          put(draft, task, { state: { kind: 'archived', archivedAt: now() }, focused: false, schedule: null }),
        );
      }),

    /** Marks a task as waiting on something outside, or changes when it asks about itself. */
    setWaiting: (source: ChangeSource, { id, remindAt, again }: SetWaitingInput) =>
      editTask(source, id, (draft, task) => {
        const { state } = task;
        if (state.kind === 'waiting' && state.remindAt === remindAt && sameInterval(state.again, again)) return commit('', task);
        const summary = state.kind === 'waiting' ? `Changed the reminder for ${quote(task.title)}` : `Marked ${quote(task.title)} as waiting`;
        return commit(summary, put(draft, task, { state: { kind: 'waiting', remindAt, again } }));
      }),

    /** Records that a task is still waiting; it asks again one interval from now. */
    markReviewed: (source: ChangeSource, id: TaskId) =>
      editTask(source, id, (draft, task) => {
        if (task.state.kind !== 'waiting') return abort({ kind: 'notWaiting', id } as const);
        const next = put(draft, task, { state: { ...task.state, remindAt: after(task.state.again, now(), timeZone()) } });
        return commit(`${quote(task.title)} is still waiting`, next);
      }),

    /** Deletes a task and removes it from every other task's blockers. */
    deleteTask: (source: ChangeSource, id: TaskId) =>
      editTask(source, id, (draft, task) => {
        draft.tasks.delete(id);
        draft.boardItems.delete(cardIdOf(id));
        for (const dependentId of dependentsOf(id, draft.tasks)) {
          const dependent = draft.tasks.get(dependentId) as Task;
          put(draft, dependent, { blockedBy: dependent.blockedBy.filter((b) => b !== id) });
        }
        return commit(`Deleted ${quote(task.title)}`, task);
      }),

    // ---- lists ----

    createList: (source: ChangeSource, input: z.infer<typeof createListInput>) =>
      store.transact(source, (draft) => {
        const list: List = { id: randomUUID() as ListId, name: input.name, color: input.color };
        draft.lists.set(list.id, list);
        return commit<List>(`Created list ${quote(list.name)}`, list);
      }),

    updateList: (source: ChangeSource, input: z.infer<typeof updateListInput>) =>
      store.transact(source, (draft) => {
        const found = getList(draft, input.id);
        if (found.kind === 'abort') return found;
        const next: List = {
          ...found.list,
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.color === undefined ? {} : { color: input.color }),
        };
        draft.lists.set(next.id, next);
        return commit(`Edited list ${quote(next.name)}`, next);
      }),

    /** Deletes a list. Its tasks stay, without a list. */
    deleteList: (source: ChangeSource, id: ListId) =>
      store.transact(source, (draft) => {
        const found = getList(draft, id);
        if (found.kind === 'abort') return found;
        draft.lists.delete(id);
        for (const task of [...draft.tasks.values()].filter((t) => t.listId === id)) {
          put(draft, task, { listId: null });
        }
        return commit(`Deleted list ${quote(found.list.name)}`, found.list);
      }),

    // ---- board ----

    board: (): readonly BoardItem[] => [...store.snapshot().boardItems.values()],

    /** Puts a task on the board at (`x`, `y`), or moves it there if it is already on it. */
    placeTask: (source: ChangeSource, input: z.infer<typeof placeTaskInput>) =>
      store.transact(source, (draft) => {
        const found = getTask(draft, input.taskId);
        if (found.kind === 'abort') return found;
        const { card, moved } = placeCard(draft, found.task, input.x, input.y);
        return commit(`${moved ? 'Moved' : 'Put'} ${quote(found.task.title)} on the board`, card);
      }),

    /** Creates a task right on the board, as one change. */
    createBoardTask: (source: ChangeSource, input: z.infer<typeof createBoardTaskInput>) =>
      store.transact(source, (draft) => {
        const inserted = insertTask(draft, input.task);
        if (inserted.kind === 'abort') return inserted;
        placeCard(draft, inserted.task, input.x, input.y);
        return commit(`Created ${quote(inserted.task.title)} on the board`, inserted.task);
      }),

    addBoardItem: (source: ChangeSource, input: z.infer<typeof addBoardItemInput>) =>
      store.transact(source, (draft) => {
        if (draft.boardItems.has(input.id)) return abort({ kind: 'boardItemExists', id: input.id } as const);
        const item: BoardItem = { ...input, z: topZ(draft) };
        draft.boardItems.set(item.id, item);
        return commit(item.kind === 'text' ? `Wrote ${describeItem(draft, item)} on the board` : `Drew ${describeItem(draft, item)} on the board`, item);
      }),

    /** Pastes copied board items as one change. Pasting a card whose task is already on the board copies the task. */
    pasteBoardItems: (source: ChangeSource, input: z.infer<typeof pasteBoardItemsInput>) =>
      store.transact(source, (draft) => {
        const pasted: BoardItem[] = [];
        for (const item of input.items) {
          if (item.kind === 'card') {
            const found = getTask(draft, item.taskId);
            if (found.kind === 'abort') return found;
            const task = draft.boardItems.has(cardIdOf(item.taskId)) ? copyTask(draft, found.task) : found.task;
            const id = cardIdOf(task.id);
            const card: BoardItem = { ...item, id, taskId: task.id, z: topZ(draft) };
            draft.boardItems.set(id, card);
            pasted.push(card);
          } else {
            if (draft.boardItems.has(item.id)) return abort({ kind: 'boardItemExists', id: item.id } as const);
            const placed: BoardItem = { ...item, z: topZ(draft) };
            draft.boardItems.set(placed.id, placed);
            pasted.push(placed);
          }
        }
        return commit(`Pasted ${describeItems(draft, pasted)} on the board`, pasted);
      }),

    moveBoardItems: (source: ChangeSource, input: z.infer<typeof moveBoardItemsInput>) =>
      store.transact(source, (draft) => {
        const moved: BoardItem[] = [];
        for (const { id, x, y } of input.moves) {
          const found = getItem(draft, id);
          if (found.kind === 'abort') return found;
          const item = { ...found.item, x, y };
          draft.boardItems.set(id, item);
          moved.push(item);
        }
        return commit(`Moved ${describeItems(draft, moved)} on the board`, moved);
      }),

    resizeBoardItem: (source: ChangeSource, input: z.infer<typeof resizeBoardItemInput>) =>
      store.transact(source, (draft) => {
        const found = getItem(draft, input.id);
        if (found.kind === 'abort') return found;
        if (found.item.kind !== 'card' && found.item.kind !== 'shape') return abort({ kind: 'notResizable', id: input.id } as const);
        const resized = boardItemSchema.safeParse({ ...found.item, w: input.w, h: input.h });
        if (!resized.success) return abort({ kind: 'sizeOutOfRange', id: input.id } as const);
        draft.boardItems.set(resized.data.id, resized.data);
        return commit(`Resized ${describeItem(draft, resized.data)} on the board`, resized.data);
      }),

    editBoardText: (source: ChangeSource, input: z.infer<typeof editBoardTextInput>) =>
      store.transact(source, (draft) => {
        const found = getItem(draft, input.id);
        if (found.kind === 'abort') return found;
        if (found.item.kind !== 'text') return abort({ kind: 'notText', id: input.id } as const);
        const item: BoardItem = { ...found.item, text: input.text, size: input.size, color: input.color };
        draft.boardItems.set(item.id, item);
        return commit(`Changed the text ${describeItem(draft, item)} on the board`, item);
      }),

    /** Takes items off the board. Tasks stay where they are; only their cards go. */
    removeBoardItems: (source: ChangeSource, input: z.infer<typeof boardItemIdsInput>) =>
      store.transact(source, (draft) => {
        const removed: BoardItem[] = [];
        for (const id of new Set(input.ids)) {
          const found = getItem(draft, id);
          if (found.kind === 'abort') return found;
          removed.push(found.item);
        }
        const summary = `Took ${describeItems(draft, removed)} off the board`;
        for (const item of removed) draft.boardItems.delete(item.id);
        return commit(summary, removed.length);
      }),

    /** Takes the cards of finished tasks (done or archived) off the board. */
    removeFinishedFromBoard: (source: ChangeSource) =>
      store.transact(source, (draft) => {
        const finished = [...draft.boardItems.values()].filter((item) => {
          if (item.kind !== 'card') return false;
          const task = draft.tasks.get(item.taskId);
          return task !== undefined && isSettled(task.state.kind);
        });
        for (const item of finished) draft.boardItems.delete(item.id);
        return commit(`Cleared ${plural(finished.length, 'finished task')} off the board`, finished.length);
      }),

    // ---- history ----

    /**
     * Makes the data look exactly as it did right after `toChangeId`, recorded as one new change.
     * Nothing in the history is removed, so a restore can itself be restored over.
     */
    restore: (input: z.infer<typeof restoreInput>) => {
      if (input.toChangeId > 0 && store.change(input.toChangeId) === null) {
        return { kind: 'failed', error: { kind: 'changeNotFound', id: input.toChangeId } } as const;
      }
      const label = input.toChangeId === 0 ? 'the beginning' : `change #${input.toChangeId}`;
      return restoreTo({ kind: 'restore', toChangeId: input.toChangeId }, (count) => `Restored to ${label} (${plural(count, 'item')} changed)`);
    },

    /**
     * Steps back one change. Repeated undos keep walking back: an undo's target is one before the
     * previous undo's target. Like any restore, it appends a change and erases nothing.
     */
    undo: () => {
      const latest = store.changePage(null, 1).changes[0];
      if (latest === undefined) return { kind: 'failed', error: { kind: 'nothingToUndo' } } as const;
      const undoneId = latest.source.kind === 'undo' ? latest.source.toChangeId : latest.id;
      if (undoneId === 0) return { kind: 'failed', error: { kind: 'nothingToUndo' } } as const;
      const undone = store.change(undoneId);
      const summary = `Undid ${undone === null ? `change #${undoneId}` : `“${undone.summary}”`}`;
      return restoreTo({ kind: 'undo', toChangeId: undoneId - 1 }, () => summary);
    },
  };
};

export type Service = ReturnType<typeof createService>;
