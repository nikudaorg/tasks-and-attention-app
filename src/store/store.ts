import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import {
  boardItemSchema,
  changeSchema,
  changeSourceSchema,
  diffSnapshots,
  entityDiffSchema,
  listSchema,
  taskSchema,
  timeZoneSchema,
  toTimestamp,
  type Change,
  type BoardItem,
  type BoardItemId,
  type ChangeSource,
  type List,
  type ListId,
  type Snapshot,
  type Task,
  type TaskId,
  type TimeZone,
} from '../domain/index.ts';

export type Draft = {
  readonly tasks: Map<TaskId, Task>;
  readonly lists: Map<ListId, List>;
  readonly boardItems: Map<BoardItemId, BoardItem>;
};

export type Step<V, E> =
  | { readonly kind: 'commit'; readonly summary: string; readonly value: V }
  | { readonly kind: 'abort'; readonly error: E };

type AnyStep = Step<unknown, unknown>;
type StepValue<S> = S extends { readonly kind: 'commit'; readonly value: infer V } ? V : never;
type StepError<S> = S extends { readonly kind: 'abort'; readonly error: infer E } ? E : never;

export type TransactResult<V, E> =
  | { readonly kind: 'committed'; readonly value: V; readonly changeId: number }
  | { readonly kind: 'unchanged'; readonly value: V }
  | { readonly kind: 'failed'; readonly error: E };

export type ChangePage = {
  readonly changes: readonly Change[];
  /** Pass as the cursor to get the next (older) page. `null`: no older changes. */
  readonly nextCursor: number | null;
};

const changeRowSchema = z.object({
  id: z.number(),
  at: z.string(),
  source: z.string().transform((s) => JSON.parse(s)).pipe(changeSourceSchema),
  summary: z.string(),
  diffs: z.string().transform((s) => JSON.parse(s)).pipe(z.array(entityDiffSchema)),
});

const parseChange = (row: unknown): Change => changeSchema.parse(changeRowSchema.parse(row));

const entityRowSchema = z.object({ kind: z.enum(['task', 'list', 'boardItem']), data: z.string() });

const migrate = (db: DatabaseSync): void => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS entities (
      kind TEXT NOT NULL,
      id   TEXT NOT NULL,
      data TEXT NOT NULL,
      PRIMARY KEY (kind, id)
    );
    CREATE TABLE IF NOT EXISTS changes (
      id      INTEGER PRIMARY KEY AUTOINCREMENT,
      at      TEXT NOT NULL,
      source  TEXT NOT NULL,
      summary TEXT NOT NULL,
      diffs   TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
};

const loadSnapshot = (db: DatabaseSync): Snapshot => {
  const tasks = new Map<TaskId, Task>();
  const lists = new Map<ListId, List>();
  const boardItems = new Map<BoardItemId, BoardItem>();
  for (const raw of db.prepare('SELECT kind, data FROM entities').all()) {
    const row = entityRowSchema.parse(raw);
    const data: unknown = JSON.parse(row.data);
    switch (row.kind) {
      case 'task': {
        const task = taskSchema.parse(data);
        tasks.set(task.id, task);
        break;
      }
      case 'list': {
        const list = listSchema.parse(data);
        lists.set(list.id, list);
        break;
      }
      case 'boardItem': {
        const item = boardItemSchema.parse(data);
        boardItems.set(item.id, item);
        break;
      }
    }
  }
  return { tasks, lists, boardItems };
};

const settingRowSchema = z.object({ value: z.string() });

const loadTimeZone = (db: DatabaseSync): TimeZone | null => {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'timeZone'").get();
  return row === undefined ? null : timeZoneSchema.parse(settingRowSchema.parse(row).value);
};

/**
 * The only way to change data. Every committed transaction writes entities and
 * its history record atomically, so the history can never drift from the data.
 */
export const createStore = (databasePath: string) => {
  if (databasePath !== ':memory:') mkdirSync(dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  migrate(db);

  let snapshot = loadSnapshot(db);
  let timeZone = loadTimeZone(db);

  const upsertEntity = db.prepare(
    'INSERT INTO entities (kind, id, data) VALUES (?, ?, ?) ON CONFLICT (kind, id) DO UPDATE SET data = excluded.data',
  );
  const deleteEntity = db.prepare('DELETE FROM entities WHERE kind = ? AND id = ?');
  const insertChange = db.prepare('INSERT INTO changes (at, source, summary, diffs) VALUES (?, ?, ?, ?)');
  const upsertTimeZone = db.prepare(
    "INSERT INTO settings (key, value) VALUES ('timeZone', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
  );
  const selectChangesAfter = db.prepare('SELECT * FROM changes WHERE id > ? ORDER BY id ASC');
  const selectChangePage = db.prepare('SELECT * FROM changes WHERE id < ? ORDER BY id DESC LIMIT ?');
  const selectChange = db.prepare('SELECT * FROM changes WHERE id = ?');

  const changesAfter = (id: number): readonly Change[] => selectChangesAfter.all(id).map(parseChange);

  const transact = <S extends AnyStep>(
    source: ChangeSource,
    run: (draft: Draft, current: Snapshot) => S,
  ): TransactResult<StepValue<S>, StepError<S>> => {
    const before = snapshot;
    const draft: Draft = { tasks: new Map(before.tasks), lists: new Map(before.lists), boardItems: new Map(before.boardItems) };
    const step = run(draft, before) as Step<StepValue<S>, StepError<S>>;
    if (step.kind === 'abort') return { kind: 'failed', error: step.error };

    const diffs = diffSnapshots(before, draft);
    if (diffs.length === 0) return { kind: 'unchanged', value: step.value };

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const diff of diffs) {
        if (diff.after === null) deleteEntity.run(diff.entity, diff.id);
        else upsertEntity.run(diff.entity, diff.id, JSON.stringify(diff.after));
      }
      const result = insertChange.run(
        toTimestamp(new Date()),
        JSON.stringify(source),
        step.summary,
        JSON.stringify(diffs),
      );
      db.exec('COMMIT');
      snapshot = { tasks: draft.tasks, lists: draft.lists, boardItems: draft.boardItems };
      return { kind: 'committed', value: step.value, changeId: Number(result.lastInsertRowid) };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };

  return {
    snapshot: (): Snapshot => snapshot,
    transact,
    /** Where the owner was last seen. `null`: not seen yet. A setting, not data, so it has no history. */
    timeZone: (): TimeZone | null => timeZone,
    setTimeZone: (zone: TimeZone): void => {
      if (zone === timeZone) return;
      upsertTimeZone.run(zone);
      timeZone = zone;
    },
    changesAfter,
    change: (id: number): Change | null => {
      const row = selectChange.get(id);
      return row === undefined ? null : parseChange(row);
    },
    changePage: (beforeId: number | null, limit: number): ChangePage => {
      const changes = selectChangePage.all(beforeId ?? Number.MAX_SAFE_INTEGER, limit + 1).map(parseChange);
      const page = changes.slice(0, limit);
      const last = page.at(-1);
      return { changes: page, nextCursor: changes.length > limit && last !== undefined ? last.id : null };
    },
  };
};

export type Store = ReturnType<typeof createStore>;
