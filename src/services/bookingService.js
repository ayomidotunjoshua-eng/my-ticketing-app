// The kitchen for bookings: book, pay and cancel.
// Gets plain values in. Returns plain values, or throws a DomainError.
// It never sees a request or a status code.

import { DomainError } from '../domain/errors.js';
import { assertTransition } from '../domain/bookingStateMachine.js';

function asRecord(body) {
  return body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {};
}

function requireText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError(`${label} must be a non-empty string`, 'VALIDATION');
  }
  return value;
}

export function createBookingService({ repos, gateway }) {
  // Missing booking: NOT_FOUND. Someone else's booking: FORBIDDEN (S13).
  async function findOwnBooking(userId, reference) {
    const booking = await repos.findBooking(reference);
    if (booking === null) {
      throw new DomainError('Booking not found', 'NOT_FOUND');
    }
    if (booking.userId !== userId) {
      throw new DomainError('This booking belongs to someone else', 'FORBIDDEN');
    }
    return booking;
  }

  return {
    // Only the caller's own bookings.
    async listMine(userId) {
      return repos.findBookingsByUser(userId);
    },

    async getMine(userId, reference) {
      return findOwnBooking(userId, reference);
    },

    async book(userId, body) {
      const { eventId, tierId, quantity } = asRecord(body);
      requireText(eventId, 'eventId');
      requireText(tierId, 'tierId');

      const event = await repos.findEvent(eventId);
      if (event === null) {
        throw new DomainError(`Event not found: ${eventId}`, 'NOT_FOUND');
      }
      // Decision for Build 4: only a published event can be booked.
      if (event.status !== 'published') {
        throw new DomainError('This event is not published, so it cannot be booked', 'INVALID_STATE');
      }
      // userId comes from the verified token, never from the request body.
      return repos.createBooking({ eventId, tierId, userId, quantity });
    },

    async pay(userId, reference, body) {
      const booking = await findOwnBooking(userId, reference);
      // Check BEFORE charging, so a paid or cancelled booking never charges the card again.
      assertTransition(booking.status, 'paid');

      const { decline = false } = asRecord(body);
      if (typeof decline !== 'boolean') {
        throw new DomainError('decline must be true or false', 'VALIDATION');
      }

      const result = await gateway.charge({ amountCents: booking.totalCents, decline });
      if (!result.success) {
        // The booking stays pending, so the attendee can try again.
        throw new DomainError('The card was declined', 'PAYMENT_DECLINED');
      }
      return repos.setBookingStatus(booking.reference, 'paid');
    },

    async cancel(userId, reference) {
      const booking = await findOwnBooking(userId, reference);
      if (booking.status === 'paid') {
        throw new DomainError('Only unpaid bookings can be cancelled for now', 'INVALID_STATE');
      }
      assertTransition(booking.status, 'cancelled');
      return repos.cancelBooking(booking.reference);
    },
  };
}
