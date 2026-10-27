import { DomainError } from './errors.js';

// The booking life cycle, written as data.
// Each key is a state. Its list holds the ONLY states it may move to.
// An empty list means the state is final: nothing leaves it.
//
// Note: the booking you built in Build 1 uses only 'pending' and 'cancelled'.
// The other states are used from Build 4 (paid) and Build 8 (refunded, checked_in).
export const BOOKING_TRANSITIONS = Object.freeze({
     pending: Object.freeze(['paid', 'cancelled']),
  paid: Object.freeze(['checked_in', 'refunded', 'cancelled']),
  cancelled: Object.freeze([]),
  refunded: Object.freeze([]),
  checked_in: Object.freeze([]),
});

export const BOOKING_STATES = Object.freeze(Object.keys(BOOKING_TRANSITIONS));

function requireState(value, label) {
  if (typeof value !== 'string' || !Object.hasOwn(BOOKING_TRANSITIONS, value)) {
    throw new DomainError(`${label} is not a booking state: ${String(value)}`, 'VALIDATION');
  }
}

export function isFinalState(state) {
  requireState(state, 'state');
  return BOOKING_TRANSITIONS[state].length === 0;
}

// Returns true or false. Never throws for a real state; throws VALIDATION for a name that is not a state.
export function canTransition(from, to) {
  requireState(from, 'from');
  requireState(to, 'to');
  return BOOKING_TRANSITIONS[from].includes(to);
}

// Same check, but an illegal move throws INVALID_TRANSITION.
export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw new DomainError(`A booking cannot move from ${from} to ${to}`, 'INVALID_TRANSITION');
  }
}
