// A pretend payment company. No real money moves, and it never sees a card number.
// charge() answers { success: true, chargeId } or { success: false, reason }.
// A decline happens only when the caller asks for one.

import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';

export function createMockPaymentGateway() {
  return {
    async charge({ amountCents, decline = false } = {}) {
      if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
        throw new DomainError('amountCents must be a non-negative whole number', 'VALIDATION');
      }
      if (decline === true) {
        return { success: false, reason: 'card_declined' };
      }
      return { success: true, chargeId: `mock_${newId()}` };
    },

    // Build 8: pays money back. Nothing real moves.
    async refund({ amountCents } = {}) {
      if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
        throw new DomainError('amountCents must be a positive whole number', 'VALIDATION');
      }
      return { success: true, refundId: `mock_refund_${newId()}` };
    },
  };
}
