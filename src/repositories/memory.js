// The store room. It is the ONLY place that touches stored data.
// Every method is async, because a real database answers later (Build 5).
// Every method hands out COPIES, so nobody can change the store by holding on to a row.
//
// For now the data lives in the same in-memory store that src/domain/inventory.js
// already uses. The repository owns that store; the services never see it.

import { DomainError } from '../domain/errors.js';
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

function copy(value) {
  return value === null || value === undefined ? value : structuredClone(value);
}

export function createMemoryRepository() {
  const store = createStore();

  return {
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
      return copy(bookTickets(store, input));
    },

    // Returns null when there is no such booking.
    async findBooking(reference) {
      return copy(findBookingByReference(store, reference));
    },

    // Cancels a pending booking and gives its seats back.
    async cancelBooking(reference) {
      return copy(cancelBooking(store, reference));
    },

    // Only saves the new status. Whether the move is allowed is decided in the service.
    async setBookingStatus(reference, status) {
      const booking = store.bookingsByReference.get(reference);
      if (booking === undefined) {
        throw new DomainError(`Booking not found: ${reference}`, 'NOT_FOUND');
      }
      booking.status = status;
      return copy(booking);
    },
  };
}
