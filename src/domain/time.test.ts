import assert from 'node:assert/strict';
import { test } from 'node:test';
import { after, dayIn, endOfDay, formatInterval, instantOf, parseInterval, type Day, type TimeZone, type Timestamp } from './time.ts';

const ny = 'America/New_York' as TimeZone;
const tbilisi = 'Asia/Tbilisi' as TimeZone;
const day = (d: string) => d as Day;
const at = (t: string) => t as Timestamp;

test('a day comes at 8:00 in the given zone, clock changes included', () => {
  assert.equal(instantOf(day('2026-11-28'), tbilisi), '2026-11-28T04:00:00.000Z');
  assert.equal(instantOf(day('2026-07-01'), ny), '2026-07-01T12:00:00.000Z');
  assert.equal(instantOf(day('2026-12-01'), ny), '2026-12-01T13:00:00.000Z');
  // Clocks go back on this day, after midnight and before 8:00.
  assert.equal(instantOf(day('2026-11-01'), ny), '2026-11-01T13:00:00.000Z');
  assert.equal(endOfDay(day('2026-11-01'), ny), '2026-11-02T05:00:00.000Z');
  assert.equal(instantOf(at('2026-11-28T10:00:00.000Z'), ny), '2026-11-28T10:00:00.000Z');
});

test('the day it is depends on the zone', () => {
  assert.equal(dayIn(at('2026-11-28T21:30:00.500Z'), tbilisi), '2026-11-29');
  assert.equal(dayIn(at('2026-11-28T02:30:00.000Z'), ny), '2026-11-27');
});

test('minutes and hours give an exact time; days and months give a day', () => {
  const now = at('2027-01-31T21:30:00.000Z');
  const from = (text: string, zone = ny) => {
    const interval = parseInterval(text);
    return interval === null ? null : after(interval, now, zone);
  };
  assert.equal(from('7 min'), '2027-01-31T21:37:00.000Z');
  assert.equal(from('7h'), '2027-02-01T04:30:00.000Z');
  assert.equal(from('7d'), '2027-02-07');
  assert.equal(from('1d', tbilisi), '2027-02-02');
  assert.equal(from('1m'), '2027-02-28');
  assert.equal(from('13m'), '2028-02-29');
});

test('lengths of time', () => {
  const read = (text: string) => {
    const interval = parseInterval(text);
    return interval === null ? null : formatInterval(interval);
  };
  for (const text of ['7min', '7h', '3d', '2w', '7m', '1y', '90min']) {
    const again = read(text);
    assert.equal(again === null ? null : read(again), again);
  }
  assert.equal(read('7 m'), '7m');
  assert.equal(read('14 days'), '2w');
  assert.equal(read('1.5h'), '90min');
  assert.equal(read('1h30'), '90min');
  assert.equal(read('60 minutes'), '1h');
  for (const text of ['', '7', '0d', 'd', '1.5d', '7x', '99y', '3pm', '9mar']) assert.equal(parseInterval(text), null, text);
});
