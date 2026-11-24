import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inView, scheduleState, taskSchema, taskViewNames, type TaskId, type Timestamp } from '../domain/index.ts';
import { createStore } from '../store/index.ts';
import { createTaskInput } from './inputs.ts';
import { createService } from './service.ts';

const ui = { kind: 'ui' } as const;

const setup = () => {
  let now = new Date('2026-01-01T09:00:00.000Z');
  const service = createService(createStore(':memory:'), () => now);
  const advanceDays = (days: number) => {
    now = new Date(now.getTime() + days * 86_400_000);
  };
  return { service, advanceDays };
};

const created = <T extends { kind: string }>(result: T) => {
  assert.equal(result.kind, 'committed');
  return (result as T & { kind: 'committed'; value: { id: TaskId } }).value;
};

const statusOf = (service: ReturnType<typeof setup>['service'], id: TaskId) => {
  const found = service.task(id);
  assert.equal(found.kind, 'found');
  return found.kind === 'found' ? found.view.status : null;
};

test('a task blocked by another becomes next once the blocker is done', () => {
  const { service } = setup();
  const first = created(service.createTask(ui, { title: 'Draft letter' }));
  const second = created(service.addNextStep(ui, { afterId: first.id, title: 'Send letter' }));

  assert.deepEqual(statusOf(service, second.id), { kind: 'blocked', by: [first.id] });
  service.completeTask(ui, first.id);
  assert.deepEqual(statusOf(service, second.id), { kind: 'next' });
});

test('dependency cycles and self-blocking are rejected', () => {
  const { service } = setup();
  const a = created(service.createTask(ui, { title: 'A' }));
  const b = created(service.createTask(ui, { title: 'B', blockedBy: [a.id] }));

  const cycle = service.updateTask(ui, { id: a.id, blockedBy: [b.id] });
  assert.deepEqual(cycle, { kind: 'failed', error: { kind: 'dependencyCycle', taskId: a.id, blockerId: b.id, blockerTitle: 'B' } });
  const self = service.updateTask(ui, { id: a.id, blockedBy: [a.id] });
  assert.deepEqual(self, { kind: 'failed', error: { kind: 'cannotBlockItself', id: a.id } });
});

test('waiting tasks come due for review and reviewing pushes the date forward', () => {
  const { service, advanceDays } = setup();
  const task = created(service.createTask(ui, { title: 'Invoice', waiting: { waitingFor: 'Accountant', reviewEveryDays: 3 } }));

  assert.deepEqual(statusOf(service, task.id), { kind: 'waiting', reviewDue: false });
  advanceDays(3);
  assert.deepEqual(statusOf(service, task.id), { kind: 'waiting', reviewDue: true });
  service.markReviewed(ui, task.id);
  assert.deepEqual(statusOf(service, task.id), { kind: 'waiting', reviewDue: false });
});

test('deleting a task unblocks its dependents', () => {
  const { service } = setup();
  const a = created(service.createTask(ui, { title: 'A' }));
  const b = created(service.createTask(ui, { title: 'B', blockedBy: [a.id] }));
  service.deleteTask(ui, a.id);
  assert.deepEqual(statusOf(service, b.id), { kind: 'next' });
});

test('restore returns to a past state by appending a change', () => {
  const { service } = setup();
  const first = service.createTask(ui, { title: 'Keep me' });
  assert.equal(first.kind, 'committed');
  const keepId = first.kind === 'committed' ? first.changeId : 0;
  const extra = created(service.createTask({ kind: 'agent', agentName: 'bot' }, { title: 'Agent mess' }));
  service.updateTask({ kind: 'agent', agentName: 'bot' }, { id: extra.id, title: 'More mess' });

  const restored = service.restore({ toChangeId: keepId });
  assert.equal(restored.kind, 'committed');
  assert.deepEqual(service.tasks().map((v) => v.task.title), ['Keep me']);

  const history = service.history({ limit: 10 });
  assert.equal(history.changes.length, 4);
  assert.deepEqual(history.changes[0]?.source, { kind: 'restore', toChangeId: keepId });

  // The restore itself can be undone.
  const beforeRestore = history.changes[1]?.id ?? 0;
  service.restore({ toChangeId: beforeRestore });
  assert.deepEqual(service.tasks().map((v) => v.task.title).sort(), ['Keep me', 'More mess']);
});

test('deleting a list keeps its tasks', () => {
  const { service } = setup();
  const list = service.createList(ui, { name: 'Buy', color: 'green' });
  assert.equal(list.kind, 'committed');
  const listId = list.kind === 'committed' ? list.value.id : (undefined as never);
  const task = created(service.createTask(ui, { title: 'Milk', listId }));
  service.deleteList(ui, listId);
  const found = service.task(task.id);
  assert.equal(found.kind === 'found' ? found.view.task.listId : 'missing', null);
});

test('repeated undo walks back one change at a time, and history keeps everything', () => {
  const { service } = setup();
  created(service.createTask(ui, { title: 'One' }));
  const two = created(service.createTask(ui, { title: 'Two' }));
  service.updateTask(ui, { id: two.id, title: 'Two edited' });
  const titles = () => service.tasks().map((v) => v.task.title).sort();

  service.undo();
  assert.deepEqual(titles(), ['One', 'Two']);
  service.undo();
  assert.deepEqual(titles(), ['One']);
  service.undo();
  assert.deepEqual(titles(), []);
  assert.deepEqual(service.undo(), { kind: 'failed', error: { kind: 'nothingToUndo' } });
  assert.equal(service.history({ limit: 50 }).changes.length, 6);

  // A restore after undoing brings everything back.
  service.restore({ toChangeId: 3 });
  assert.deepEqual(titles(), ['One', 'Two edited']);
});

test('scheduled tasks know whether their slot is upcoming, running or over, and show in Focus', () => {
  const { service, advanceDays } = setup();
  const start = '2026-01-01T12:00:00.000Z';
  const task = created(service.createTask(ui, { title: 'Standup', schedule: { start: start as never, minutes: 30 } }));
  const view = () => {
    const found = service.task(task.id);
    assert.equal(found.kind, 'found');
    return found.kind === 'found' ? found.view : (undefined as never);
  };
  const s = view().task.schedule;
  assert.ok(s !== null);
  assert.equal(scheduleState(s, '2026-01-01T11:59:00.000Z' as Timestamp), 'upcoming');
  assert.equal(scheduleState(s, '2026-01-01T12:10:00.000Z' as Timestamp), 'now');
  assert.equal(scheduleState(s, '2026-01-01T12:30:00.000Z' as Timestamp), 'over');

  const clock = { now: '2026-01-01T09:00:00.000Z' as Timestamp, horizon: '2026-01-01T23:59:59.000Z' as Timestamp };
  assert.equal(inView('focus', view().task, view().status, clock), true);
  const yesterday = { now: '2025-12-31T09:00:00.000Z' as Timestamp, horizon: '2025-12-31T23:59:59.000Z' as Timestamp };
  assert.equal(inView('focus', view().task, view().status, yesterday), false);

  service.updateTask(ui, { id: task.id, schedule: null });
  assert.equal(view().task.schedule, null);
  advanceDays(1);
});

test('a task planned for more than a day ahead is in Scheduled, and in Next from 24 hours before', () => {
  const { service, advanceDays } = setup();
  const at = (start: string) => ({ start: start as Timestamp, minutes: 30 });
  const far = created(service.createTask(ui, { title: 'Dentist', schedule: at('2026-01-03T09:00:00.000Z') }));
  const near = created(service.createTask(ui, { title: 'Standup', schedule: at('2026-01-02T09:00:00.000Z') }));
  assert.deepEqual(statusOf(service, far.id), { kind: 'scheduled' });
  assert.deepEqual(viewsOf(service, far.id, '2026-01-01T09:00:00.000Z'), ['scheduled']);
  assert.deepEqual(statusOf(service, near.id), { kind: 'next' });

  const step = created(service.addNextStep(ui, { afterId: far.id, title: 'Pay the dentist' }));
  service.updateTask(ui, { id: step.id, schedule: at('2026-01-09T09:00:00.000Z') });
  assert.deepEqual(statusOf(service, step.id), { kind: 'blocked', by: [far.id] });

  advanceDays(1);
  assert.deepEqual(statusOf(service, far.id), { kind: 'next' });
  service.completeTask(ui, far.id);
  assert.deepEqual(statusOf(service, step.id), { kind: 'scheduled' });
  service.updateTask(ui, { id: step.id, schedule: null });
  assert.deepEqual(statusOf(service, step.id), { kind: 'next' });
});

test('tasks stored before scheduling existed read as unscheduled', () => {
  const legacy = { id: 'a', title: 'Old', notes: '', state: { kind: 'open' }, listId: null, blockedBy: [], focused: false,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
  assert.equal(taskSchema.parse(legacy).schedule, null);
});

const viewsOf = (service: ReturnType<typeof setup>['service'], id: TaskId, now: string) => {
  const found = service.task(id);
  if (found.kind !== 'found') throw new Error('task not found');
  const clock = { now: now as Timestamp, horizon: now as Timestamp };
  return taskViewNames.filter((view) => inView(view, found.view.task, found.view.status, clock));
};

test('a maybe task moves to Next when its reminder is due, and can go back or become a plan', () => {
  const { service, advanceDays } = setup();
  const task = created(service.createTask(ui, { title: 'Learn the cello', focused: true }));
  service.setMaybe(ui, { id: task.id, remindAt: '2026-01-03T00:00:00.000Z' as Timestamp });
  assert.deepEqual(statusOf(service, task.id), { kind: 'maybe', reminderDue: false });
  assert.deepEqual(viewsOf(service, task.id, '2026-01-01T09:00:00.000Z'), ['maybe']);

  advanceDays(2);
  assert.deepEqual(statusOf(service, task.id), { kind: 'maybe', reminderDue: true });
  assert.deepEqual(viewsOf(service, task.id, '2026-01-03T09:00:00.000Z'), ['next']);

  service.setMaybe(ui, { id: task.id, remindAt: null });
  advanceDays(500);
  assert.deepEqual(statusOf(service, task.id), { kind: 'maybe', reminderDue: false });

  service.reopenTask(ui, task.id);
  assert.deepEqual(statusOf(service, task.id), { kind: 'next' });
});

test('scheduling or starring a maybe task decides to do it', () => {
  const { service } = setup();
  const slot = { start: '2026-01-01T12:00:00.000Z' as Timestamp, minutes: 30 };
  const a = created(service.createTask(ui, { title: 'A', maybe: { remindAt: null } }));
  const b = created(service.createTask(ui, { title: 'B', maybe: { remindAt: null } }));
  service.updateTask(ui, { id: a.id, schedule: slot });
  service.updateTask(ui, { id: b.id, title: 'B2' });
  assert.deepEqual(statusOf(service, a.id), { kind: 'next' });
  assert.deepEqual(statusOf(service, b.id), { kind: 'maybe', reminderDue: false });
  service.setMaybe(ui, { id: a.id, remindAt: null });
  const back = service.task(a.id);
  assert.equal(back.kind === 'found' && back.view.task.schedule, null);
});

test('an archived task stops blocking, and blocks again when brought back', () => {
  const { service } = setup();
  const first = created(service.createTask(ui, { title: 'First' }));
  const second = created(service.addNextStep(ui, { afterId: first.id, title: 'Second' }));
  service.archiveTask(ui, first.id);
  assert.deepEqual(statusOf(service, first.id), { kind: 'archived' });
  assert.deepEqual(viewsOf(service, first.id, '2026-01-01T09:00:00.000Z'), ['archive']);
  assert.deepEqual(statusOf(service, second.id), { kind: 'next' });
  service.reopenTask(ui, first.id);
  assert.deepEqual(statusOf(service, second.id), { kind: 'blocked', by: [first.id] });
});

test('a task cannot be created in Maybe and planned at the same time', () => {
  const maybe = { remindAt: null };
  assert.equal(createTaskInput.safeParse({ title: 'A', maybe }).success, true);
  assert.equal(createTaskInput.safeParse({ title: 'A', maybe, focused: true }).success, false);
  assert.equal(createTaskInput.safeParse({ title: 'A', maybe, waiting: { waitingFor: 'B', reviewEveryDays: 1 } }).success, false);
});

test('completing a task can add the next one, ready to do, as one undoable change', () => {
  const { service } = setup();
  const list = created(service.createList(ui, { name: 'Calls', color: 'blue' }) as never) as unknown as { id: never };
  const a = created(service.createTask(ui, { title: 'Call', listId: list.id, waiting: { waitingFor: 'Anna', reviewEveryDays: 2 } }));
  const b = created(service.completeThenAdd(ui, { id: a.id, title: 'Send the summary' }));

  assert.deepEqual(statusOf(service, a.id), { kind: 'done' });
  assert.deepEqual(statusOf(service, b.id), { kind: 'next' });
  const added = service.task(b.id);
  assert.equal(added.kind === 'found' && added.view.task.listId, list.id);
  assert.deepEqual(added.kind === 'found' && added.view.task.blockedBy, [a.id]);

  assert.deepEqual(service.completeThenAdd(ui, { id: a.id, title: 'Again' }), { kind: 'failed', error: { kind: 'alreadySettled', title: 'Call' } });
  service.undo();
  assert.equal(service.task(b.id).kind, 'taskNotFound');
  assert.deepEqual(statusOf(service, a.id), { kind: 'waiting', reviewDue: false });
});
