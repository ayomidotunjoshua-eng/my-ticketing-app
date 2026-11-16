// The ONLY file the pages use to get data. Right now it answers from mockData.js.
// The answers have the same shape as the real API (docs/api-examples.md), and a
// failure is an ApiError with the same `code` the real API sends.
// In Build 7 only THIS file changes: it will call fetch instead.
import { MOCK_EVENTS } from './mockData.js';

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

const MAX_TICKETS = 10;
const SORTS = ['date', 'price', 'availability'];
const REFERENCE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const events = structuredClone(MOCK_EVENTS);
const bookings = new Map();
const pause = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms));
const seatsOf = (tier) => tier.capacity - tier.sold;
const text = (value) => String(value ?? '').toLowerCase();

function describeEvent(event) {
  return { ...structuredClone(event), tiers: event.tiers.map((t) => ({ ...t, seatsLeft: seatsOf(t) })) };
}

// What search returns: a short summary with no tier list.
function summarize(event) {
  const prices = event.tiers.map((t) => t.priceCents);
  return {
    id: event.id, title: event.title, city: event.city, venue: event.venue,
    startsAt: event.startsAt, status: event.status,
    tierCount: event.tiers.length,
    minPriceCents: prices.length ? Math.min(...prices) : null,
    seatsLeft: event.tiers.reduce((sum, t) => sum + seatsOf(t), 0),
  };
}

const byText = (a, b) => (text(a) < text(b) ? -1 : text(a) > text(b) ? 1 : 0);
const tieBreak = (a, b) => byText(a.title, b.title) || byText(a.id, b.id);
const COMPARATORS = {
  date: (a, b) => new Date(a.startsAt) - new Date(b.startsAt) || tieBreak(a, b),
  price: (a, b) => (a.minPriceCents ?? Infinity) - (b.minPriceCents ?? Infinity) || tieBreak(a, b),
  availability: (a, b) => b.seatsLeft - a.seatsLeft || tieBreak(a, b),
};

// query: { q, city, maxPriceCents, sort }  ->  { events: [summary, ...] }
export async function listEvents(query = {}) {
  await pause();
  const { q, city, maxPriceCents, sort = 'date' } = query;
  if (maxPriceCents !== undefined && (!Number.isInteger(maxPriceCents) || maxPriceCents < 0)) {
    throw new ApiError('VALIDATION', 'maxPriceCents must be a whole number of at least 0', 400);
  }
  if (!SORTS.includes(sort)) throw new ApiError('VALIDATION', `sort must be one of: ${SORTS.join(', ')}`, 400);

  const needle = text(q).trim();
  const wantedCity = text(city).trim();
  const found = events
    .filter((e) => e.status === 'published')
    .map(summarize)
    .filter((e) => !needle || `${e.title}\n${e.venue}`.toLowerCase().includes(needle))
    .filter((e) => !wantedCity || text(e.city) === wantedCity)
    .filter((e) => maxPriceCents === undefined || (e.minPriceCents !== null && e.minPriceCents <= maxPriceCents))
    .sort(COMPARATORS[sort]);
  return { events: found };
}

// -> one event with its tiers (the same shape as the real "publish" answer)
export async function getEvent(eventId) {
  await pause();
  const event = events.find((e) => e.id === eventId && e.status === 'published');
  if (!event) throw new ApiError('NOT_FOUND', `Event not found: ${eventId}`, 404);
  return describeEvent(event);
}

// { eventId, tierId, quantity } -> a pending booking
export async function createBooking({ eventId, tierId, quantity } = {}) {
  await pause();
  const event = events.find((e) => e.id === eventId);
  if (!event) throw new ApiError('NOT_FOUND', `Event not found: ${eventId}`, 404);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_TICKETS) {
    throw new ApiError('VALIDATION', `quantity must be a whole number from 1 to ${MAX_TICKETS}`, 400);
  }
  const tier = event.tiers.find((t) => t.id === tierId);
  if (!tier) throw new ApiError('NOT_FOUND', `Ticket tier not found: ${tierId}`, 404);
  if (seatsOf(tier) < quantity) throw new ApiError('SOLD_OUT', 'Not enough tickets remain in this tier', 409);

  tier.sold += quantity;
  let reference = '';
  do {
    reference = Array.from({ length: 8 }, () => REFERENCE_LETTERS[Math.floor(Math.random() * REFERENCE_LETTERS.length)]).join('');
  } while (bookings.has(reference));
  const booking = {
    id: crypto.randomUUID(), reference, eventId, tierId, attendeeName: 'web-user',
    quantity, totalCents: tier.priceCents * quantity, status: 'pending',
  };
  bookings.set(reference, booking);
  return { ...booking };
}

// pay(reference, { decline: true }) -> PAYMENT_DECLINED, booking stays pending
export async function pay(reference, { decline = false } = {}) {
  await pause(300);
  const booking = bookings.get(reference);
  if (!booking) throw new ApiError('NOT_FOUND', 'Booking not found', 404);
  if (booking.status !== 'pending') {
    throw new ApiError('INVALID_TRANSITION', `A ${booking.status} booking cannot be paid`, 409);
  }
  if (decline) throw new ApiError('PAYMENT_DECLINED', 'The card was declined', 402);
  booking.status = 'paid';
  return { ...booking };
}
