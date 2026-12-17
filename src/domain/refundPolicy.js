// The refund rule, as a pure function. No database, no clock of its own:
// the caller says what "now" is, so tests can check every boundary.
//
//   7 days or more before the start  -> 100%
//   2 days or more before the start  ->  50%
//   less than 2 days                 ->   0%
//
// An exact boundary belongs to the better tier. Money is whole cents, rounded DOWN.

import { DomainError } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new DomainError('amountCents must be a non-negative whole number', 'VALIDATION');
  }
  const msLeft = new Date(startsAt).getTime() - new Date(now).getTime();
  if (Number.isNaN(msLeft)) {
    throw new DomainError('startsAt and now must be valid dates', 'VALIDATION');
  }
  if (msLeft <= 0) {
    throw new DomainError('The event has already started, so it cannot be refunded', 'EVENT_STARTED');
  }

  let percent = 0;
  if (msLeft >= 7 * DAY_MS) percent = 100;
  else if (msLeft >= 2 * DAY_MS) percent = 50;

  return { percent, refundCents: Math.floor((amountCents * percent) / 100) };
}
