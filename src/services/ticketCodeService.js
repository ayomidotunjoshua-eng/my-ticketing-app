// Issues the signed code shown on "My tickets" (S14/S15). Only a PAID booking gets one.
import { DomainError } from '../domain/errors.js';
import { signTicket } from '../lib/ticketToken.js';

export function createTicketCodeService({ ticketSecret, now = () => Date.now() }) {
  return {
    issue(booking) {
      if (booking.status !== 'paid') {
        throw new DomainError('Only a paid booking has a ticket code', 'INVALID_STATE');
      }
      return signTicket(booking.reference, ticketSecret, { now: now() });
    },
  };
}
