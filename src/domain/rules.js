// Small checks that more than one file needs, so each rule has ONE home.
// They used to live inside inventory.js. Both inventory.js (in memory) and
// repositories/sqlite.js (database) import them from here.
//
// NOTE: requireRecord and parseStartsAt are also still written out inside
// inventory.js. They were not moved yet, because moving them means one more
// change to inventory.js.

import { DomainError } from './errors.js';

export const MAX_BOOKING_QUANTITY = 10;

export function requireRecord(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new DomainError(`${label} must be an object`, 'VALIDATION');
  }
}

export function requireText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError(`${label} must be a non-empty string`, 'VALIDATION');
  }
  return value.trim();
}

export function requirePositiveInteger(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new DomainError(`${label} must be a positive whole number`, 'VALIDATION');
  }
}

export function requireNonNegativeCents(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new DomainError('priceCents must be a non-negative whole number', 'VALIDATION');
  }
}

// Turns the startsAt input into a UTC ISO string, or throws VALIDATION.
export function parseStartsAt(startsAt) {
  // new Date(null) and new Date(0) are valid dates (1970), so only text or a Date is accepted.
  if (typeof startsAt !== 'string' && !(startsAt instanceof Date)) {
    throw new DomainError('startsAt must be a valid date', 'VALIDATION');
  }
  const date = new Date(startsAt);
  if (Number.isNaN(date.getTime())) {
    throw new DomainError('startsAt must be a valid date', 'VALIDATION');
  }
  // JavaScript quietly turns "2026-02-30" into 2 March. Reject dates that do not round-trip.
  if (typeof startsAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(startsAt)
      && date.toISOString().slice(0, 10) !== startsAt) {
    throw new DomainError('startsAt must be a real calendar date', 'VALIDATION');
  }
  return date.toISOString();
}

// Build 8: how long things may wait.
export const BOOKING_HOLD_MS = 15 * 60 * 1000; // an unpaid booking holds its seats for 15 minutes
export const OFFER_MS = 10 * 60 * 1000;        // a waitlist offer holds its seats for 10 minutes
