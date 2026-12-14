// The kitchen for the waitlist: join, see my entries, accept an offer, and hand freed seats on.
// Gets plain values in. Returns plain values, or throws a DomainError.

import { DomainError } from '../domain/errors.js';
import { OFFER_MS } from '../domain/rules.js';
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

export function createWaitlistService({ repos, clock = createSystemClock(), offerMs = OFFER_MS }) {
  // Give any free seats to the first people in line, each with a deadline.
  async function offerSeats(tierId) {
    const until = new Date(clock.now().getTime() + offerMs).toISOString();
    return repos.offerSeatsToWaitlist(tierId, until);
  }

  // Offers that ran out of time are expired, and their seats go to the next person in line.
  async function processExpiredOffers() {
    const expired = await repos.expireOffers(clock.now().toISOString());
    for (const tierId of new Set(expired.map((entry) => entry.tierId))) {
      await offerSeats(tierId);
    }
    return expired.length;
  }

  return {
    offerSeats,
    processExpiredOffers,

    async join(userId, body) {
      const { eventId, tierId, quantity = 1 } = asRecord(body);
      requireText(eventId, 'eventId');
      requireText(tierId, 'tierId');
      return repos.joinWaitlist({
        eventId, tierId, quantity, userId, createdAt: clock.now().toISOString(),
      });
    },

    // My entries that are waiting or hold an offer. The page uses offeredUntil for the countdown.
    async mine(userId) {
      await processExpiredOffers();
      return repos.listWaitlistFor(userId);
    },

    async accept(userId, entryId) {
      await processExpiredOffers();
      return repos.acceptOffer(entryId, userId, clock.now().toISOString());
    },
  };
}
