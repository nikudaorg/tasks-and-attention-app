import assert from 'node:assert/strict';
import { test } from 'node:test';
import { momentToText, parseMoment, parseWhen, scheduleToText } from './when.ts';

// Monday 23 Nov 2026, 14:10 local time.
const now = new Date(2026, 10, 23, 14, 10);
const slot = (d: number, h: number, m: number, minutes: number) => ({ start: new Date(2026, 10, d, h, m).toISOString(), minutes });

const when = (text: string) => {
  const r = parseWhen(text, now);
  return r.kind === 'valid' ? r.schedule : r.kind;
};
const moment = (text: string) => {
  const r = parseMoment(text, now);
  return r.kind === 'valid' ? r.moment : r.kind;
};
const exact = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).toISOString();

test('a bare time is today, or tomorrow once its slot is over', () => {
  assert.deepEqual(when('15:00'), slot(23, 15, 0, 30));
  assert.deepEqual(when('14:00 1h'), slot(23, 14, 0, 60)); // running now
  assert.deepEqual(when('9'), slot(24, 9, 0, 30));
  assert.deepEqual(when('3pm'), slot(23, 15, 0, 30));
});

test('days, dates, ranges and lengths', () => {
  assert.deepEqual(when('tomorrow 9:30 1h'), slot(24, 9, 30, 60));
  assert.deepEqual(when('fri 14-15:30'), slot(27, 14, 0, 90));
  assert.deepEqual(when('28.11 10:00 45min'), slot(28, 10, 0, 45));
  assert.deepEqual(when('nov 28 3pm'), slot(28, 15, 0, 30));
  assert.deepEqual(when('28 nov at 10'), slot(28, 10, 0, 30));
  assert.deepEqual(when('2026-11-30 8:00 1h30m'), slot(30, 8, 0, 90));
  assert.deepEqual(when('mon 9'), slot(30, 9, 0, 30)); // today's 9:00 is over
});

test('a date without a time is the whole day', () => {
  assert.deepEqual(when('today'), { start: '2026-11-23' });
  assert.deepEqual(when('tomorrow'), { start: '2026-11-24' });
  assert.deepEqual(when('fri'), { start: '2026-11-27' });
  assert.deepEqual(when('mon'), { start: '2026-11-30' });
  assert.deepEqual(when('1.3'), { start: '2027-03-01' });
});

test('how far ahead: minutes and hours are exact, days and months are dates', () => {
  for (const text of ['in 7 min', 'in 7min', 'in 7 minutes', '7 min', '+7min', '+ 7 min']) assert.equal(moment(text), exact(23, 14, 17), text);
  for (const text of ['in 7h', 'in 7 hours', '7h']) assert.equal(moment(text), exact(23, 21, 10), text);
  for (const text of ['in 7d', 'in 7 days', '7d', '1w', 'in 1 week']) assert.equal(moment(text), '2026-11-30', text);
  for (const text of ['in 7m', 'in 7 months', '7m']) assert.equal(moment(text), '2027-06-23', text);
  assert.equal(moment('in 1y'), '2027-11-23');
  assert.equal(moment('in 7d at 15:00'), exact(30, 15));
  assert.deepEqual(when('in 2h 1h'), slot(23, 16, 10, 60));
  assert.deepEqual(when('now 1h'), slot(23, 14, 10, 60));
  assert.deepEqual(when('in 7d'), { start: '2026-11-30' });
});

test('the same texts work for reminders', () => {
  assert.equal(moment('15:00'), exact(23, 15));
  assert.equal(moment('14:05'), exact(24, 14, 5));
  assert.equal(moment('fri'), '2026-11-27');
  assert.equal(moment('fri 15:00'), exact(27, 15));
  assert.equal(moment('mar 1'), '2027-03-01');
  assert.equal(moment('1 mar'), '2027-03-01');
  assert.equal(moment('2027-03-01'), '2027-03-01');
});

test('what they reject', () => {
  assert.equal(when('  '), 'empty');
  assert.equal(moment(''), 'empty');
  for (const text of ['soonish', '25:00', '31.2', 'in', 'in 3', 'in x', '+', 'tomorrow 1h', '2026-01-01', '1.3.2026', 'today 9:00', 'in 2h 15:00', '0d']) {
    assert.equal(when(text), 'invalid', text);
    assert.equal(moment(text), 'invalid', text);
  }
  for (const text of ['today', 'now', '15:00 1h', 'fri 14-15']) assert.equal(moment(text), 'invalid', text);
});

test('what is shown for editing reads back the same', () => {
  for (const text of ['15:00', 'tomorrow 9:30 1h', 'fri 14-15:30', '28.11 10:00 45min', 'today', 'fri', 'in 7m']) {
    const r = parseWhen(text, now);
    assert.ok(r.kind === 'valid');
    assert.deepEqual(when(scheduleToText(r.schedule, now)), r.schedule, text);
  }
  for (const text of ['in 7h', 'in 1d', 'in 7m', 'fri 15:00']) {
    const r = parseMoment(text, now);
    assert.ok(r.kind === 'valid');
    assert.equal(moment(momentToText(r.moment, now)), r.moment, text);
  }
});
