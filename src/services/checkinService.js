// Staff check-in (Build 9, S14 and S15).
// A code that was edited or made up is INVALID_TICKET. A cancelled or refunded booking's
// code is rejected. A code already used is DUPLICATE_SCAN, and shows when it was first
// used. Two staff scanning the same code at the same moment: exactly one is admitted,
// because repos.checkIn() is one atomic update, never a read then a write.

import { DomainError } from '../domain/errors.js';
import { verifyTicket } from '../lib/ticketToken.js';

export function createCheckinService({ repos, ticketSecret, now = () => new Date().toISOString() }) {
  return {
    // eventId is optional: when given, a code for a different event is rejected too.
    async checkIn({ code, eventId }) {
      const { reference } = verifyTicket(code, ticketSecret); // throws INVALID_TICKET on a bad code

      const existing = await repos.findBooking(reference);
      if (existing === null) throw new DomainError('This ticket code is not valid', 'INVALID_TICKET');
      if (typeof eventId === 'string' && eventId !== '' && existing.eventId !== eventId) {
        throw new DomainError('This ticket is for a different event', 'INVALID_TICKET');
      }
      if (existing.status === 'cancelled' || existing.status === 'refunded') {
        throw new DomainError(`This booking was ${existing.status}`, 'INVALID_TICKET');
      }

      const result = await repos.checkIn(reference, now());
      if (result.changed) {
        return { reference, checkedInAt: result.booking.checkedInAt };
      }
      // Someone already won the race, or the booking was never paid.
      if (result.booking?.status === 'checked_in') {
        throw new DomainError(
          `Already checked in at ${result.booking.checkedInAt}`,
          'DUPLICATE_SCAN',
          { checkedInAt: result.booking.checkedInAt },
        );
      }
      throw new DomainError('This booking is not a paid ticket', 'INVALID_TICKET');
    },
  };
}
