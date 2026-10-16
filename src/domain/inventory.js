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
    !(store.waitlistsByEvent instanceof Map)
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
    waitlistsByEvent: new Map(),
  };
}

export function createEvent(store, input = {}) {
  requireStore(store);
  requireRecord(input, 'event');
  const { name } = input;
  const eventName = requireText(name, 'name');
  const event = {
    id: newId(),
    name: eventName,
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
    status: 'booked',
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
  if (booking.status !== 'booked') {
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
  const { eventId, attendeeName, quantity = 1 } = input;
  const event = requireEvent(store, eventId);
  const name = requireText(attendeeName, 'attendeeName');
  requirePositiveInteger(quantity, 'quantity');
  if (quantity > MAX_BOOKING_QUANTITY) {
    throw new DomainError(
      `A waitlist request cannot contain more than ${MAX_BOOKING_QUANTITY} tickets`,
      'VALIDATION',
    );
  }
  if (event.tiers.size === 0) {
    throw new DomainError('An event needs a ticket tier before waitlisting', 'INVALID_STATE');
  }

  let queue = store.waitlistsByEvent.get(event.id);
  if (queue === undefined) {
    queue = new Queue();
    store.waitlistsByEvent.set(event.id, queue);
  }

  const entry = {
    id: newId(),
    eventId: event.id,
    attendeeName: name,
    quantity,
  };
  queue.enqueue(entry);
  return entry;
}
