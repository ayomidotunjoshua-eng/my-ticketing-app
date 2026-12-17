import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateRefund } from '../src/domain/refundPolicy.js';

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const startsAt = new Date('2026-12-20T18:00:00Z');
const at = (msBefore) => new Date(startsAt.getTime() - msBefore);
const refund = (msBefore, amountCents = 10000) =>
  calculateRefund({ amountCents, startsAt, now: at(msBefore) }).refundCents;

test('10 days before: 100%', () => assert.equal(refund(10 * DAY), 10000));
test('exactly 7 days: 100% (a boundary belongs to the better tier)', () => assert.equal(refund(7 * DAY), 10000));
test('6 days 23 hours: 50%', () => assert.equal(refund(7 * DAY - HOUR), 5000));
test('3 days before: 50%', () => assert.equal(refund(3 * DAY), 5000));
test('exactly 2 days: 50% (a boundary belongs to the better tier)', () => assert.equal(refund(2 * DAY), 5000));
test('1 day 23 hours: 0%', () => assert.equal(refund(2 * DAY - HOUR), 0));
test('1 day before: 0%', () => assert.equal(refund(DAY), 0));
test('odd cents round down', () => assert.equal(refund(3 * DAY, 9999), 4999));
test('the percent is returned too', () => {
  assert.equal(calculateRefund({ amountCents: 100, startsAt, now: at(8 * DAY) }).percent, 100);
  assert.equal(calculateRefund({ amountCents: 100, startsAt, now: at(4 * DAY) }).percent, 50);
  assert.equal(calculateRefund({ amountCents: 100, startsAt, now: at(HOUR) }).percent, 0);
});
test('an event that has started throws EVENT_STARTED', () => {
  assert.throws(() => refund(0), { code: 'EVENT_STARTED' });
  assert.throws(() => refund(-HOUR), { code: 'EVENT_STARTED' });
});
test('bad money or bad dates are VALIDATION', () => {
  assert.throws(() => calculateRefund({ amountCents: 1.5, startsAt, now: at(DAY) }), { code: 'VALIDATION' });
  assert.throws(() => calculateRefund({ amountCents: -1, startsAt, now: at(DAY) }), { code: 'VALIDATION' });
  assert.throws(() => calculateRefund({ amountCents: 100, startsAt: 'not a date', now: new Date() }), { code: 'VALIDATION' });
});
