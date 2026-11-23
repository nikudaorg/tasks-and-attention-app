import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseWhen, slotToText } from './when.ts';

// Monday 23 Nov 2026, 14:10 local time.
const now = new Date(2026, 10, 23, 14, 10);
const local = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m);

const ok = (text: string) => {
  const r = parseWhen(text, now);
  assert.equal(r.kind, 'valid', `${text}: ${r.kind === 'invalid' ? r.reason : r.kind}`);
  return r.kind === 'valid' ? r : (undefined as never);
};

test('a bare time is today, or tomorrow once its slot is over', () => {
  assert.deepEqual(ok('15:00'), { kind: 'valid', start: local(23, 15), minutes: 30 });
  assert.deepEqual(ok('14:00 1h'), { kind: 'valid', start: local(23, 14), minutes: 60 }); // running now
  assert.deepEqual(ok('9'), { kind: 'valid', start: local(24, 9), minutes: 30 });
  assert.deepEqual(ok('3pm'), { kind: 'valid', start: local(23, 15), minutes: 30 });
});

test('days, dates, ranges and durations', () => {
  assert.deepEqual(ok('tomorrow 9:30 1h'), { kind: 'valid', start: local(24, 9, 30), minutes: 60 });
  assert.deepEqual(ok('fri 14-15:30'), { kind: 'valid', start: local(27, 14), minutes: 90 });
  assert.deepEqual(ok('28.11 10:00 45m'), { kind: 'valid', start: local(28, 10), minutes: 45 });
  assert.deepEqual(ok('nov 28 3pm'), { kind: 'valid', start: local(28, 15), minutes: 30 });
  assert.deepEqual(ok('28 nov at 10'), { kind: 'valid', start: local(28, 10), minutes: 30 });
  assert.deepEqual(ok('2026-12-01 8:00 1h30m'), { kind: 'valid', start: new Date(2026, 11, 1, 8), minutes: 90 });
  assert.deepEqual(ok('mon 9'), { kind: 'valid', start: local(30, 9), minutes: 30 }); // today's 9:00 is over
});

test('relative starts', () => {
  assert.deepEqual(ok('in 2h'), { kind: 'valid', start: local(23, 16, 10), minutes: 30 });
  assert.deepEqual(ok('+30m 15m'), { kind: 'valid', start: local(23, 14, 40), minutes: 15 });
  assert.deepEqual(ok('now 1h'), { kind: 'valid', start: local(23, 14, 10), minutes: 60 });
});

test('what it rejects', () => {
  assert.equal(parseWhen('', now).kind, 'empty');
  assert.equal(parseWhen('tomorrow', now).kind, 'invalid');
  assert.equal(parseWhen('soonish', now).kind, 'invalid');
  assert.equal(parseWhen('25:00', now).kind, 'invalid');
});

test('slots round-trip through their edit text', () => {
  for (const text of ['15:00', 'tomorrow 9:30 1h', 'fri 14-15:30', '28.11 10:00 45m']) {
    const slot = ok(text);
    assert.deepEqual(ok(slotToText(slot.start, slot.minutes, now)), slot);
  }
});
