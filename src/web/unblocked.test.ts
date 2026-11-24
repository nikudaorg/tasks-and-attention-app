import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TaskId, TaskStatus } from '../domain/index.ts';
import { newlyUnblocked } from './unblocked.ts';

const id = (s: string) => s as TaskId;
const state = (statuses: Record<string, TaskStatus>) =>
  new Map(Object.entries(statuses).map(([k, status]) => [id(k), { status }] as const));
const next: TaskStatus = { kind: 'next' };
const done: TaskStatus = { kind: 'done' };
const blocked = (...by: string[]): TaskStatus => ({ kind: 'blocked', by: by.map(id) });

test('a task is newly unblocked when its last blocker is done', () => {
  assert.deepEqual(newlyUnblocked(state({ a: next, b: blocked('a') }), state({ a: done, b: next })), ['b']);
});

test('still blocked by something else, already next, or newly created is not newly unblocked', () => {
  const before = state({ a: next, b: blocked('a', 'c'), c: next, d: next });
  assert.deepEqual(newlyUnblocked(before, state({ a: done, b: blocked('c'), c: next, d: next, e: next })), []);
});

test('removing or archiving the blocker is not finishing it', () => {
  const before = state({ a: next, b: blocked('a') });
  assert.deepEqual(newlyUnblocked(before, state({ a: next, b: next })), []);
  assert.deepEqual(newlyUnblocked(before, state({ a: { kind: 'archived' }, b: next })), []);
});

test('an unblocked waiting or maybe task is not in next', () => {
  assert.deepEqual(newlyUnblocked(state({ a: next, b: blocked('a') }), state({ a: done, b: { kind: 'waiting', reviewDue: false } })), []);
});
