import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRemind, remindToText } from './remind.ts';

// Monday 23 Nov 2026, 14:10 local time.
const now = new Date(2026, 10, 23, 14, 10);
const at = (text: string) => {
  const r = parseRemind(text, now);
  return r.kind === 'valid' ? remindToText(r.at) : r.kind;
};

test('lengths of time count from today', () => {
  assert.equal(at('3'), '26.11.2026');
  assert.equal(at('2w'), '7.12.2026');
  assert.equal(at('in 2 weeks'), '7.12.2026');
  assert.equal(at('1m'), '23.12.2026');
  assert.equal(at('1y'), '23.11.2027');
});

test('days and dates mean the next one', () => {
  assert.equal(at('tomorrow'), '24.11.2026');
  assert.equal(at('fri'), '27.11.2026');
  assert.equal(at('mon'), '30.11.2026');
  assert.equal(at('28.11'), '28.11.2026');
  assert.equal(at('1.3'), '1.3.2027');
  assert.equal(at('mar 1'), '1.3.2027');
  assert.equal(at('1 mar'), '1.3.2027');
  assert.equal(at('2027-03-01'), '1.3.2027');
});

test('no text is no reminder; past days and nonsense are refused', () => {
  assert.equal(at('  '), 'empty');
  for (const text of ['today', '1.3.2026', '2026-01-01', 'someday', '0', '15:00', 'fri 15:00', '99999']) assert.equal(at(text), 'invalid', text);
});

test('a saved reminder reads back as the same day', () => {
  for (const text of ['2w', '1.3', '1y']) assert.equal(at(at(text)), at(text));
});
