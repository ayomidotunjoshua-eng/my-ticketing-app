import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOKING_STATES, BOOKING_TRANSITIONS, canTransition, assertTransition, isFinalState,
} from '../src/domain/bookingStateMachine.js';

function code(fn) {
  try { fn(); } catch (e) { return e.code; }
  return undefined;
}

const ALLOWED = [
  ['pending', 'paid'],
  ['pending', 'cancelled'],
  ['paid', 'checked_in'],
  ['paid', 'refunded'],
  ['paid', 'cancelled'],
];

test('there are exactly five booking states', () => {
  assert.deepEqual([...BOOKING_STATES].sort(), ['cancelled', 'checked_in', 'paid', 'pending', 'refunded']);
});

for (const [from, to] of ALLOWED) {
  test(`allowed: ${from} -> ${to}`, () => {
    assert.equal(canTransition(from, to), true);
    assert.doesNotThrow(() => assertTransition(from, to));
  });
}

// Every pair of states that is NOT in the allowed list must be refused.
for (const from of BOOKING_STATES) {
  for (const to of BOOKING_STATES) {
    if (ALLOWED.some(([a, b]) => a === from && b === to)) continue;
    test(`illegal: ${from} -> ${to} is INVALID_TRANSITION`, () => {
      assert.equal(canTransition(from, to), false);
      assert.equal(code(() => assertTransition(from, to)), 'INVALID_TRANSITION');
    });
  }
}

test('paying a cancelled booking is refused', () => {
  assert.equal(code(() => assertTransition('cancelled', 'paid')), 'INVALID_TRANSITION');
});

test('cancelled, refunded and checked_in are final', () => {
  for (const state of ['cancelled', 'refunded', 'checked_in']) {
    assert.equal(isFinalState(state), true);
    assert.deepEqual(BOOKING_TRANSITIONS[state], []);
  }
  assert.equal(isFinalState('pending'), false);
  assert.equal(isFinalState('paid'), false);
});

test('a name that is not a state is VALIDATION, not a silent false', () => {
  assert.equal(code(() => canTransition('pending', 'flying')), 'VALIDATION');
  assert.equal(code(() => canTransition(undefined, 'paid')), 'VALIDATION');
  assert.equal(code(() => assertTransition('toString', 'paid')), 'VALIDATION');
});

test('the transition table cannot be changed from outside', () => {
  assert.throws(() => { 'use strict'; BOOKING_TRANSITIONS.cancelled.push('paid'); });
  assert.equal(canTransition('cancelled', 'paid'), false);
});
