// The store room. It is the ONLY place that touches stored data.
// Every method is async, because a real database answers later (Build 5).
// Every method hands out COPIES, so nobody can change the store by holding on to a row.
//
// For now the data lives in the same in-memory store that src/domain/inventory.js
// already uses. The repository owns that store; the services never see it.

import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import {
  createStore,
  createEvent,
  addTier,
  publishEvent,
  listEventSummaries,
  bookTickets,
  cancelBooking,
  findBookingByReference,
} from '../domain/inventory.js';

// The Build 1 domain core calls the owner "attendeeName". Outside the repository the
// field is "userId", so this is the one place that translates between the two.
function toBooking(booking) {
  if (booking === null || booking === undefined) return booking;
  const { attendeeName, ...rest } = booking;
  return { ...rest, userId: attendeeName };
}

function copy(value) {
  return value === null || value === undefined ? value : structuredClone(value);
}

export function createMemoryRepository() {
  const store = createStore();
  const usersById = new Map();
  const userIdByEmail = new Map(); // lower-case email -> id

  return {
    // Users (Build 7). The repository only saves; the rules live in authService.
    async createUser({ email, passwordHash, role }) {
      const key = email.toLowerCase();
      if (userIdByEmail.has(key)) {
        throw new DomainError('That email is already registered', 'EMAIL_TAKEN');
      }
      const user = { id: newId(), email, passwordHash, role };
      usersById.set(user.id, user);
      userIdByEmail.set(key, user.id);
      return copy(user);
    },

    // Returns null when there is no such user.
    async findUserByEmail(email) {
      const id = userIdByEmail.get(String(email).toLowerCase());
      return id === undefined ? null : copy(usersById.get(id));
    },

    async findUserById(id) {
      return copy(usersById.get(id) ?? null);
    },

    async createEvent(input) {
      return copy(createEvent(store, input));
    },

    async addTier(eventId, input) {
      return copy(addTier(store, eventId, input));
    },

    // Returns null when there is no such event.
    async findEvent(eventId) {
      return copy(store.events.get(eventId) ?? null);
    },

    async publishEvent(eventId) {
      return copy(publishEvent(store, eventId));
    },

    async listEventSummaries(options) {
      return listEventSummaries(store, options);
    },

    async createBooking(input) {
      const { userId, createdAt, ...rest } = input;
      const booking = bookTickets(store, { ...rest, attendeeName: userId });
      // Build 8: the Build 1 core does not know these fields, so the repository adds them.
      booking.createdAt = createdAt ?? new Date().toISOString();
      booking.refundCents = 0;
      booking.cancelReason = null;
      return toBooking(copy(booking));
    },

    async findBookingsByUser(userId) {
      return [...store.bookingsByReference.values()].filter((b) => b.attendeeName === userId).map((b) => toBooking(copy(b)));
    },

    async listEventsByOrganizer(organizerId) {
      return [...store.events.values()].filter((e) => e.organizerId === organizerId).map(copy);
    },

    // Returns null when there is no such booking.
    async findBooking(reference) {
      return toBooking(copy(findBookingByReference(store, reference)));
    },

    // Tries to check a booking in. Node runs one request at a time with no pause inside
    // this function, so two "simultaneous" calls still run one after the other here;
    // only the first one sees status === 'paid' and wins.
    async checkIn(reference, now = new Date().toISOString()) {
      const booking = store.bookingsByReference.get(reference);
      if (booking === undefined) return { changed: false, booking: null };
      if (booking.status !== 'paid') return { changed: false, booking: toBooking(copy(booking)) };
      booking.status = 'checked_in';
      booking.checkedInAt = now;
      return { changed: true, booking: toBooking(copy(booking)) };
    },

    // Cancels a pending booking and gives its seats back.
    async cancelBooking(reference, reason = 'user') {
      const booking = cancelBooking(store, reference);
      booking.cancelReason = reason;
      return toBooking(copy(booking));
    },

    // Build 8: cancels a PAID booking. Nothing in here waits, so two cancels cannot mix.
    async cancelPaidBooking(reference, { status, refundCents }) {
      const booking = store.bookingsByReference.get(reference);
      if (booking === undefined) {
        throw new DomainError(`Booking not found: ${reference}`, 'NOT_FOUND');
      }
      if (booking.status !== 'paid') {
        throw new DomainError('Booking has already been cancelled or refunded', 'INVALID_STATE');
      }
      const tier = store.events.get(booking.eventId)?.tiers.get(booking.tierId);
      if (tier === undefined || tier.sold < booking.quantity) {
        throw new DomainError('Booking inventory is inconsistent', 'INVALID_STATE');
      }
      tier.sold -= booking.quantity;
      booking.status = status;
      booking.refundCents = refundCents;
      booking.cancelReason = 'user';
      return toBooking(copy(booking));
    },

    // Build 8: pending bookings created BEFORE the cutoff (an ISO time).
    async listStalePendingBookings(cutoffIso) {
      return [...store.bookingsByReference.values()]
        .filter((b) => b.status === 'pending' && b.createdAt !== undefined && b.createdAt < cutoffIso)
        .map((b) => toBooking(copy(b)));
    },

    // Only saves the new status. Whether the move is allowed is decided in the service.
    async setBookingStatus(reference, status) {
      const booking = store.bookingsByReference.get(reference);
      if (booking === undefined) {
        throw new DomainError(`Booking not found: ${reference}`, 'NOT_FOUND');
      }
      booking.status = status;
      return toBooking(copy(booking));
    },
  };
}
