import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Task, Timestamp } from '../domain/index.ts';
import type { TaskView } from '../service/index.ts';
import { doneWithinDay } from './model.ts';

const view = (state: Task['state']) => ({ task: { state } }) as TaskView;
const now = '2026-11-24T12:00:00.000Z' as Timestamp;
const doneAt = (at: string) => view({ kind: 'done', completedAt: at as Timestamp });

test('a finished task stays in Next for 24 hours', () => {
  assert.equal(doneWithinDay(doneAt('2026-11-24T11:59:00.000Z'), now), true);
  assert.equal(doneWithinDay(doneAt('2026-11-23T12:01:00.000Z'), now), true);
  assert.equal(doneWithinDay(doneAt('2026-11-23T12:00:00.000Z'), now), false);
  // The page's clock ticks every 30 seconds, so a task can be finished slightly "after" it.
  assert.equal(doneWithinDay(doneAt('2026-11-24T12:00:20.000Z'), now), true);
  assert.equal(doneWithinDay(view({ kind: 'open' }), now), false);
  assert.equal(doneWithinDay(view({ kind: 'archived', archivedAt: now }), now), false);
});
