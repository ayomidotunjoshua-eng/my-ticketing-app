// The kitchen for bookings: book, pay, cancel (with refund) and expire.
// Gets plain values in. Returns plain values, or throws a DomainError.
// It never sees a request or a status code.

import { DomainError } from '../domain/errors.js';
import { assertTransition } from '../domain/bookingStateMachine.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { BOOKING_HOLD_MS } from '../domain/rules.js';
import { createSystemClock } from '../lib/clock.js';

function asRecord(body) {
  return body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {};
}

function requireText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError(`${label} must be a non-empty string`, 'VALIDATION');
  }
  return value;
}

// clock: where "now" comes from (tests use a fake one).
// holdMs: how long an unpaid booking keeps its seats.
// onSeatsFreed(tierId): called whenever seats come back, so the waitlist can be offered them.
export function createBookingService({
  repos,
  gateway,
  clock = createSystemClock(),
  holdMs = BOOKING_HOLD_MS,
  onSeatsFreed = async () => {},
}) {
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

  // Adds the moment an unpaid booking stops holding its seats, so the page can show a countdown.
  function describe(booking) {
    if (booking.status === 'pending' && booking.createdAt) {
      return { ...booking, expiresAt: new Date(new Date(booking.createdAt).getTime() + holdMs).toISOString() };
    }
    return booking;
  }

  // A pending booking is stale when it is older than the hold time.
  function isStale(booking) {
    if (!booking.createdAt) return false;
    return new Date(booking.createdAt).getTime() < clock.now().getTime() - holdMs;
  }

  // Cancels one stale booking. Returns false if someone else already changed it.
  async function expire(booking) {
    try {
      await repos.cancelBooking(booking.reference, 'expired');
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      return false;
    }
    await onSeatsFreed(booking.tierId);
    return true;
  }

  async function refundFor(booking) {
    const event = await repos.findEvent(booking.eventId);
    if (event === null) {
      throw new DomainError('Event not found', 'NOT_FOUND');
    }
    return calculateRefund({
      amountCents: booking.totalCents,
      startsAt: event.startsAt,
      now: clock.now(),
    });
  }

  return {
    // Only the caller's own bookings.
    async listMine(userId) {
      return (await repos.findBookingsByUser(userId)).map(describe);
    },

    async getMine(userId, reference) {
      return describe(await findOwnBooking(userId, reference));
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
      const booking = await repos.createBooking({
        eventId, tierId, userId, quantity, createdAt: clock.now().toISOString(),
      });
      return describe(booking);
    },

    async pay(userId, reference, body) {
      const booking = await findOwnBooking(userId, reference);

      // S10: an expired booking can no longer be paid.
      if (booking.status === 'cancelled' && booking.cancelReason === 'expired') {
        throw new DomainError('This booking expired, so it can no longer be paid', 'BOOKING_EXPIRED');
      }
      // The expiry job may not have run yet: an old unpaid booking counts as expired right now.
      if (booking.status === 'pending' && isStale(booking)) {
        await expire(booking);
        throw new DomainError('This booking expired, so it can no longer be paid', 'BOOKING_EXPIRED');
      }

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

    // What would I get back if I cancelled right now? The page shows this BEFORE you confirm.
    async previewRefund(userId, reference) {
      const booking = await findOwnBooking(userId, reference);
      assertTransition(booking.status, 'cancelled');
      if (booking.status === 'pending') {
        return { paid: false, percent: 0, refundCents: 0 };
      }
      const { percent, refundCents } = await refundFor(booking);
      return { paid: true, percent, refundCents };
    },

    async cancel(userId, reference) {
      const booking = await findOwnBooking(userId, reference);
      // A booking that is already cancelled, refunded or checked in is rejected here.
      assertTransition(booking.status, 'cancelled');

      if (booking.status === 'pending') {
        const cancelled = await repos.cancelBooking(booking.reference, 'user');
        await onSeatsFreed(booking.tierId);
        return { ...cancelled, refundPercent: 0 };
      }

      // A paid booking: work out the refund, then claim the booking, then pay the money back.
      const { percent, refundCents } = await refundFor(booking);
      const finalStatus = refundCents > 0 ? 'refunded' : 'cancelled';
      assertTransition('paid', finalStatus);

      // Claim the booking FIRST (a compare-and-set on the status). Only one request can win it,
      // so the money is paid back once and the seats are released once.
      const done = await repos.cancelPaidBooking(booking.reference, { status: finalStatus, refundCents });
      if (refundCents > 0) {
        await gateway.refund({ amountCents: refundCents });
      }
      await onSeatsFreed(booking.tierId);
      return { ...done, refundPercent: percent };
    },

    // Called by the maintenance job. Returns how many bookings it expired.
    async expireUnpaid() {
      const cutoff = new Date(clock.now().getTime() - holdMs).toISOString();
      const stale = await repos.listStalePendingBookings(cutoff);
      let expired = 0;
      for (const booking of stale) {
        if (await expire(booking)) expired += 1;
      }
      return expired;
    },
  };
}
