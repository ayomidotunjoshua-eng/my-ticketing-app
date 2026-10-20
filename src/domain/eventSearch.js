// Pure functions: summaries in, a NEW list out. Nothing is modified.
// A "summary" is what listEventSummaries() in inventory.js returns:
// { id, title, city, venue, startsAt, status, tierCount, minPriceCents, seatsLeft }

import { DomainError } from './errors.js';
import { mergeSort } from './sorting.js';

export const SORT_OPTIONS = ['date', 'price', 'availability'];

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function parseDate(value, field) {
  const ms = typeof value === 'string' || value instanceof Date ? new Date(value).getTime() : NaN;
  if (Number.isNaN(ms)) throw new DomainError(`${field} must be a valid date`, 'VALIDATION');
  // JavaScript quietly turns "2026-02-30" into 2 March. Reject dates that do not round-trip.
  if (typeof value === 'string' && DATE_ONLY.test(value) && new Date(ms).toISOString().slice(0, 10) !== value) {
    throw new DomainError(`${field} must be a real calendar date`, 'VALIDATION');
  }
  return ms;
}

function isBlank(value) {
  return value === undefined || value === null || value === '';
}

export function filterEvents(summaries, criteria = {}) {
  const { q, city, from, to, maxPriceCents, onlyAvailable } = criteria;

  // Validate everything first, so a bad input fails even on an empty list.
  const fromMs = isBlank(from) ? undefined : parseDate(from, 'from');
  let toMs;
  let toExclusive = false;
  if (!isBlank(to)) {
    toMs = parseDate(to, 'to');
    // "2026-12-05" means the WHOLE of 5 December, so the limit is the start of the next day.
    if (typeof to === 'string' && DATE_ONLY.test(to)) {
      toMs += DAY_MS;
      toExclusive = true;
    }
  }
  if (!isBlank(maxPriceCents) && (!Number.isInteger(maxPriceCents) || maxPriceCents < 0)) {
    throw new DomainError('maxPriceCents must be a whole number of at least 0', 'VALIDATION');
  }

  const needle = isBlank(q) ? '' : String(q).trim().toLowerCase();
  const wantedCity = isBlank(city) ? '' : String(city).trim().toLowerCase();

  return summaries.filter((event) => {
    if (needle) {
      const text = `${event.title}\n${event.venue ?? ''}`.toLowerCase();
      if (!text.includes(needle)) return false;
    }
    if (wantedCity && event.city.toLowerCase() !== wantedCity) return false;

    const startMs = new Date(event.startsAt).getTime();
    if (fromMs !== undefined && startMs < fromMs) return false;
    if (toMs !== undefined && (toExclusive ? startMs >= toMs : startMs > toMs)) return false;

    if (!isBlank(maxPriceCents)) {
      // No tiers means no price, so the event cannot match a price filter.
      if (event.minPriceCents === null || event.minPriceCents > maxPriceCents) return false;
    }
    if (onlyAvailable && event.seatsLeft <= 0) return false;
    return true;
  });
}

function byText(a, b) {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
}

// Every comparator ends with title, then id, so the order is always the same.
function tieBreak(a, b) {
  return byText(a.title, b.title) || byText(a.id, b.id);
}

const COMPARATORS = {
  date: (a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime() || tieBreak(a, b),
  price: (a, b) => {
    // Events with no price go last.
    if (a.minPriceCents === null && b.minPriceCents === null) return tieBreak(a, b);
    if (a.minPriceCents === null) return 1;
    if (b.minPriceCents === null) return -1;
    return a.minPriceCents - b.minPriceCents || tieBreak(a, b);
  },
  availability: (a, b) => b.seatsLeft - a.seatsLeft || tieBreak(a, b),
};

export function sortEvents(summaries, sortBy = 'date') {
  if (!SORT_OPTIONS.includes(sortBy)) {
    throw new DomainError(`sortBy must be one of: ${SORT_OPTIONS.join(', ')}`, 'VALIDATION');
  }
  return mergeSort(summaries, COMPARATORS[sortBy]);
}

export function searchEvents(summaries, criteria = {}, sortBy = 'date') {
  return sortEvents(filterEvents(summaries, criteria), sortBy);
}
