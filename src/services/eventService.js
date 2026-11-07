// The kitchen for events: organizer actions and public search.
// Gets plain values in. Returns plain values, or throws a DomainError.
// It never sees a request or a status code.

import { DomainError } from '../domain/errors.js';
import { seatsLeft } from '../domain/inventory.js';
import { searchEvents } from '../domain/eventSearch.js';

function asRecord(body) {
  return body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {};
}

function describeTier(tier) {
  return { ...tier, seatsLeft: seatsLeft(tier) };
}

function describeEvent(event) {
  return {
    id: event.id,
    organizerId: event.organizerId,
    title: event.title,
    city: event.city,
    venue: event.venue,
    startsAt: event.startsAt,
    status: event.status,
    tiers: [...event.tiers.values()].map(describeTier),
  };
}

// Query values always arrive as text, so turn them into the types the search rules expect.
function readSearch(query) {
  const criteria = {};
  for (const key of ['q', 'city', 'from', 'to']) {
    if (query[key] !== undefined) criteria[key] = query[key];
  }
  const price = query.maxPriceCents;
  if (price !== undefined && price !== '') {
    if (!/^\d+$/.test(price)) {
      throw new DomainError('maxPriceCents must be a whole number of at least 0', 'VALIDATION');
    }
    criteria.maxPriceCents = Number(price);
  }
  const available = query.onlyAvailable;
  if (available !== undefined && available !== '') {
    if (available !== 'true' && available !== 'false') {
      throw new DomainError('onlyAvailable must be true or false', 'VALIDATION');
    }
    criteria.onlyAvailable = available === 'true';
  }
  return { criteria, sortBy: query.sort ?? 'date' };
}

export function createEventService({ repos }) {
  return {
    async createEvent(userId, body) {
      const { title, city, venue, startsAt } = asRecord(body);
      // The organizer is whoever is asking, never what the body says.
      const event = await repos.createEvent({ title, city, venue, startsAt, organizerId: userId });
      return describeEvent(event);
    },

    async addTier(eventId, body) {
      const { name, priceCents, capacity } = asRecord(body);
      const tier = await repos.addTier(eventId, { name, priceCents, capacity });
      return describeTier(tier);
    },

    async publishEvent(eventId) {
      return describeEvent(await repos.publishEvent(eventId));
    },

    async searchEvents(query) {
      const { criteria, sortBy } = readSearch(query);
      const summaries = await repos.listEventSummaries({ publishedOnly: true });
      return searchEvents(summaries, criteria, sortBy);
    },
  };
}
