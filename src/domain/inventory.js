import { DomainError } from './errors.js';
import { newId, newReference } from './ids.js';
import { Queue } from './waitlistQueue.js';

const MAX_BOOKING_QUANTITY = 10;

function requireStore(store) {
  if (
    store === null ||
    typeof store !== 'object' ||
    !(store.events instanceof Map) ||
    !(store.bookingsByReference instanceof Map) ||
    !(store.waitlistsByTier instanceof Map)
  ) {
    throw new DomainError('A valid inventory store is required', 'VALIDATION');
  }
}

function requireRecord(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new DomainError(`${label} must be an object`, 'VALIDATION');
  }
}

function requireText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError(`${label} must be a non-empty string`, 'VALIDATION');
  }
  return value.trim();
}

function requirePositiveInteger(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new DomainError(`${label} must be a positive whole number`, 'VALIDATION');
  }
}

function requireNonNegativeCents(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new DomainError('priceCents must be a non-negative whole number', 'VALIDATION');
  }
}

function requireEvent(store, eventId) {
  requireText(eventId, 'eventId');
  const event = store.events.get(eventId);
  if (event === undefined) {
    throw new DomainError(`Event not found: ${eventId}`, 'NOT_FOUND');
  }
  return event;
}

export function createStore() {
  return {
    events: new Map(),
    bookingsByReference: new Map(),
    waitlistsByTier: new Map(), // tierId -> Queue (one waitlist for each tier)
  };
}

export function createEvent(store, input = {}) {
  requireStore(store);
  requireRecord(input, 'event');
  const { title, city, venue = '', startsAt, organizerId } = input;
  const eventTitle = requireText(title, 'title');
  const eventCity = requireText(city, 'city');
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
  const event = {
    id: newId(),
    organizerId,
    title: eventTitle,
    city: eventCity,
    venue: String(venue).trim(),
    startsAt: date.toISOString(),
    status: 'draft',
    tiers: new Map(),
  };
  store.events.set(event.id, event);
  return event;
}

export function addTier(store, eventId, input = {}) {
  requireStore(store);
  const event = requireEvent(store, eventId);
  requireRecord(input, 'tier');
  const { name, priceCents, capacity } = input;
  const tierName = requireText(name, 'name');
  requireNonNegativeCents(priceCents);
  requirePositiveInteger(capacity, 'capacity');

  for (const tier of event.tiers.values()) {
    if (tier.name.toLocaleLowerCase() === tierName.toLocaleLowerCase()) {
      throw new DomainError(`A tier named "${tierName}" already exists`, 'CONFLICT');
    }
  }

  const tier = {
    id: newId(),
    name: tierName,
    priceCents,
    capacity,
    sold: 0,
  };
  event.tiers.set(tier.id, tier);
  return tier;
}

export function seatsLeft(tier) {
  return tier.capacity - tier.sold;
}

export function publishEvent(store, eventId) {
  requireStore(store);
  const event = requireEvent(store, eventId);
  if (event.status === 'published') {
    throw new DomainError('Event is already published', 'INVALID_STATE');
  }
  if (event.tiers.size === 0) {
    throw new DomainError('Add at least one ticket tier before publishing', 'INVALID_STATE');
  }
  event.status = 'published';
  return event;
}

export function unpublishEvent(store, eventId) {
  requireStore(store);
  const event = requireEvent(store, eventId);
  if (event.status !== 'published') {
    throw new DomainError('Event is not published', 'INVALID_STATE');
  }
  event.status = 'draft';
  return event;
}

// Returns NEW plain objects, so callers can filter and sort them without touching
// the store. minPriceCents is null when the event has no tiers.
export function listEventSummaries(store, { publishedOnly = true } = {}) {
  requireStore(store);
  const summaries = [];
  for (const event of store.events.values()) {
    if (publishedOnly && event.status !== 'published') continue;
    const tiers = [...event.tiers.values()];
    summaries.push({
      id: event.id,
      title: event.title,
      city: event.city,
      venue: event.venue,
      startsAt: event.startsAt,
      status: event.status,
      tierCount: tiers.length,
      minPriceCents: tiers.length ? Math.min(...tiers.map((t) => t.priceCents)) : null,
      seatsLeft: tiers.reduce((sum, t) => sum + seatsLeft(t), 0),
    });
  }
  return summaries;
}

export function bookTickets(store, input = {}) {
  requireStore(store);
  requireRecord(input, 'booking');
  const {
    eventId,
    tierId,
    attendeeName,
    quantity,
  } = input;
  const event = requireEvent(store, eventId);
  requireText(tierId, 'tierId');
  const name = requireText(attendeeName, 'attendeeName');
  requirePositiveInteger(quantity, 'quantity');
  if (quantity > MAX_BOOKING_QUANTITY) {
    throw new DomainError(
      `A booking cannot contain more than ${MAX_BOOKING_QUANTITY} tickets`,
      'VALIDATION',
    );
  }

  const tier = event.tiers.get(tierId);
  if (tier === undefined) {
    throw new DomainError(`Ticket tier not found: ${tierId}`, 'NOT_FOUND');
  }
  if (tier.capacity - tier.sold < quantity) {
    throw new DomainError('Not enough tickets remain in this tier', 'SOLD_OUT');
  }

  const booking = {
    id: newId(),
    reference: newReference(),
    eventId: event.id,
    tierId: tier.id,
    attendeeName: name,
    quantity,
    totalCents: tier.priceCents * quantity,
    status: 'pending',
  };
  if (!Number.isSafeInteger(booking.totalCents)) {
    throw new DomainError('Booking total exceeds the supported money range', 'VALIDATION');
  }
  if (store.bookingsByReference.has(booking.reference)) {
    throw new DomainError('Could not generate a unique booking reference', 'CONFLICT');
  }

  tier.sold += quantity;
  store.bookingsByReference.set(booking.reference, booking);
  return booking;
}

export function cancelBooking(store, reference) {
  requireStore(store);
  const bookingReference = requireText(reference, 'reference');
  const booking = store.bookingsByReference.get(bookingReference);
  if (booking === undefined) {
    throw new DomainError(`Booking not found: ${bookingReference}`, 'NOT_FOUND');
  }
  if (booking.status !== 'pending') {
    throw new DomainError('Booking has already been cancelled', 'INVALID_STATE');
  }

  const event = store.events.get(booking.eventId);
  const tier = event?.tiers.get(booking.tierId);
  if (tier === undefined || tier.sold < booking.quantity) {
    throw new DomainError('Booking inventory is inconsistent', 'INVALID_STATE');
  }

  tier.sold -= booking.quantity;
  booking.status = 'cancelled';
  return booking;
}

export function findBookingByReference(store, reference) {
  requireStore(store);
  const bookingReference = requireText(reference, 'reference');
  return store.bookingsByReference.get(bookingReference) ?? null;
}

export function joinWaitlist(store, input = {}) {
  requireStore(store);
  requireRecord(input, 'waitlist entry');
  const { eventId, tierId, attendeeName, quantity = 1 } = input;
  const event = requireEvent(store, eventId);
  requireText(tierId, 'tierId');
  const tier = event.tiers.get(tierId);
  if (tier === undefined) {
    throw new DomainError(`Ticket tier not found: ${tierId}`, 'NOT_FOUND');
  }
  const name = requireText(attendeeName, 'attendeeName');
  requirePositiveInteger(quantity, 'quantity');
  if (quantity > MAX_BOOKING_QUANTITY) {
    throw new DomainError(
      `A waitlist request cannot contain more than ${MAX_BOOKING_QUANTITY} tickets`,
      'VALIDATION',
    );
  }

  // One queue for each tier: someone waiting for VIP never blocks someone waiting for General.
  let queue = store.waitlistsByTier.get(tier.id);
  if (queue === undefined) {
    queue = new Queue();
    store.waitlistsByTier.set(tier.id, queue);
  }

  const entry = {
    id: newId(),
    eventId: event.id,
    tierId: tier.id,
    attendeeName: name,
    quantity,
  };
  queue.enqueue(entry);
  return entry;
}
