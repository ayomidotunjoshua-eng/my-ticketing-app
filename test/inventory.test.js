import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createStore, createEvent, addTier, publishEvent, unpublishEvent,
  listEventSummaries, bookTickets, seatsLeft, joinWaitlist,
} from '../src/domain/inventory.js';

const base = { title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Yaba Hub', startsAt: '2026-12-05T17:00:00Z', organizerId: 'o1' };

// Returns the error code a function throws, or undefined if it does not throw.
function code(fn) {
  try { fn(); } catch (e) { return e.code; }
  return undefined;
}

function book(store, event, tier, quantity, attendeeName = 'Ada') {
  return bookTickets(store, { eventId: event.id, tierId: tier.id, attendeeName, quantity });
}

// ---------- S02: create an event ----------
test('S02: a new event is a draft with an id and is not on the public list', () => {
  const store = createStore();
  const event = createEvent(store, base);
  assert.equal(event.status, 'draft');
  assert.ok(event.id);
  assert.equal(event.title, 'Lagos Tech Meetup');
  assert.equal(event.city, 'Lagos');
  assert.equal(event.venue, 'Yaba Hub');
  assert.equal(listEventSummaries(store).length, 0);
});

test('S02: missing title, missing city or a bad date is VALIDATION and nothing is saved', () => {
  const store = createStore();
  assert.equal(code(() => createEvent(store, { ...base, title: '  ' })), 'VALIDATION');
  assert.equal(code(() => createEvent(store, { ...base, city: undefined })), 'VALIDATION');
  assert.equal(code(() => createEvent(store, { ...base, startsAt: 'not a date' })), 'VALIDATION');
  assert.equal(code(() => createEvent(store, { ...base, startsAt: '2026-02-30' })), 'VALIDATION');
  assert.equal(store.events.size, 0);
});

test('S02: a missing date is VALIDATION, not 1 January 1970', () => {
  const store = createStore();
  for (const startsAt of [undefined, null, 0]) {
    assert.equal(code(() => createEvent(store, { ...base, startsAt })), 'VALIDATION', String(startsAt));
  }
  assert.equal(store.events.size, 0);
});

// ---------- S03: tiers ----------
test('S03: a tier is saved with 0 sold and all seats left', () => {
  const store = createStore();
  const event = createEvent(store, base);
  const tier = addTier(store, event.id, { name: 'General', priceCents: 500000, capacity: 100 });
  assert.equal(tier.sold, 0);
  assert.equal(seatsLeft(tier), 100);
});

test('S03: a fractional price or capacity below 1 is VALIDATION and nothing is saved', () => {
  const store = createStore();
  const event = createEvent(store, base);
  assert.equal(code(() => addTier(store, event.id, { name: 'G', priceCents: 10.5, capacity: 5 })), 'VALIDATION');
  assert.equal(code(() => addTier(store, event.id, { name: 'G', priceCents: 100, capacity: 0 })), 'VALIDATION');
  assert.equal(event.tiers.size, 0);
});

test('S03: an unknown event id is NOT_FOUND', () => {
  assert.equal(code(() => addTier(createStore(), 'nope', { name: 'G', priceCents: 1, capacity: 1 })), 'NOT_FOUND');
});

test('S03 (Build 1 rule kept): two tiers with the same name are CONFLICT', () => {
  const store = createStore();
  const event = createEvent(store, base);
  addTier(store, event.id, { name: 'General', priceCents: 1000, capacity: 5 });
  assert.equal(code(() => addTier(store, event.id, { name: 'general', priceCents: 2000, capacity: 5 })), 'CONFLICT');
});

// ---------- S04: publish and unpublish ----------
function draftWithTier() {
  const store = createStore();
  const event = createEvent(store, base);
  addTier(store, event.id, { name: 'General', priceCents: 1000, capacity: 5 });
  return { store, event };
}

test('S04.1 publish: a draft with a tier becomes published and joins the public list', () => {
  const { store, event } = draftWithTier();
  assert.equal(listEventSummaries(store).length, 0);
  publishEvent(store, event.id);
  assert.equal(store.events.get(event.id).status, 'published');
  assert.equal(listEventSummaries(store).length, 1);
});

test('S04.2 no tiers: publishing is INVALID_STATE and the event stays a draft', () => {
  const store = createStore();
  const event = createEvent(store, base);
  assert.equal(code(() => publishEvent(store, event.id)), 'INVALID_STATE');
  assert.equal(event.status, 'draft');
  assert.equal(listEventSummaries(store).length, 0);
});

test('S04.3 unpublish: a published event goes back to draft and leaves the public list', () => {
  const { store, event } = draftWithTier();
  publishEvent(store, event.id);
  unpublishEvent(store, event.id);
  assert.equal(store.events.get(event.id).status, 'draft');
  assert.equal(listEventSummaries(store).length, 0);
  assert.equal(listEventSummaries(store, { publishedOnly: false }).length, 1);
});

test('S04.4 wrong state: publishing a published event, or unpublishing a draft, is INVALID_STATE', () => {
  const { store, event } = draftWithTier();
  assert.equal(code(() => unpublishEvent(store, event.id)), 'INVALID_STATE');
  publishEvent(store, event.id);
  assert.equal(code(() => publishEvent(store, event.id)), 'INVALID_STATE');
  assert.equal(store.events.get(event.id).status, 'published');
});

test('S04.5 unknown event: publish and unpublish are NOT_FOUND', () => {
  const store = createStore();
  assert.equal(code(() => publishEvent(store, 'nope')), 'NOT_FOUND');
  assert.equal(code(() => unpublishEvent(store, 'nope')), 'NOT_FOUND');
});

test('summaries show cheapest price and total seats left, and are copies', () => {
  const store = createStore();
  const event = createEvent(store, base);
  addTier(store, event.id, { name: 'VIP', priceCents: 900000, capacity: 5 });
  const general = addTier(store, event.id, { name: 'General', priceCents: 500000, capacity: 10 });
  book(store, event, general, 3);
  const [summary] = listEventSummaries(store, { publishedOnly: false });
  assert.equal(summary.minPriceCents, 500000);
  assert.equal(summary.seatsLeft, 12);
  summary.title = 'changed';
  assert.equal(store.events.get(event.id).title, 'Lagos Tech Meetup');
  const empty = createEvent(store, { ...base, title: 'No tiers' });
  const all = listEventSummaries(store, { publishedOnly: false });
  assert.equal(all.find((s) => s.id === empty.id).minPriceCents, null);
});

// ---------- S06: booking ----------
function eventWithSeats(seats) {
  const store = createStore();
  const event = createEvent(store, base);
  const tier = addTier(store, event.id, { name: 'General', priceCents: 500000, capacity: seats });
  publishEvent(store, event.id);
  return { store, event, tier };
}

test('S06: booking 2 of 3 seats makes a pending booking priced in whole cents', () => {
  const { store, event, tier } = eventWithSeats(3);
  const booking = book(store, event, tier, 2);
  assert.equal(booking.status, 'pending');
  assert.equal(booking.quantity, 2);
  assert.equal(booking.totalCents, 1000000);
  assert.equal(seatsLeft(tier), 1);
});

test('S06: asking for more than is left is SOLD_OUT and changes nothing', () => {
  const { store, event, tier } = eventWithSeats(3);
  book(store, event, tier, 2);
  assert.equal(code(() => book(store, event, tier, 2, 'Bayo')), 'SOLD_OUT');
  assert.equal(seatsLeft(tier), 1);
  assert.equal(store.bookingsByReference.size, 1);
});

test('S06: quantity 0, negative, fractional or above 10 is VALIDATION', () => {
  const { store, event, tier } = eventWithSeats(50);
  for (const q of [0, -1, 1.5, 11, '2', NaN]) {
    assert.equal(code(() => book(store, event, tier, q)), 'VALIDATION', `quantity ${q}`);
  }
  assert.equal(seatsLeft(tier), 50);
  assert.equal(store.bookingsByReference.size, 0);
});

// ---------- Waitlists: one queue for each tier ----------
function join(store, event, tier, attendeeName, quantity) {
  return joinWaitlist(store, { eventId: event.id, tierId: tier.id, attendeeName, quantity });
}

test('waitlist: joining puts you at the end of that tier\'s line', () => {
  const { store, event, tier } = eventWithSeats(1);
  book(store, event, tier, 1);
  join(store, event, tier, 'Dara', 1);
  const entry = join(store, event, tier, 'Emeka', 2);
  assert.equal(entry.tierId, tier.id);
  assert.equal(entry.quantity, 2);
  const queue = store.waitlistsByTier.get(tier.id);
  assert.equal(queue.size, 2);
  assert.equal(queue.peek().attendeeName, 'Dara');
});

test('waitlist: each tier has its own line', () => {
  const { store, event, tier } = eventWithSeats(1);
  const vip = addTier(store, event.id, { name: 'VIP', priceCents: 900000, capacity: 1 });
  join(store, event, tier, 'Dara', 1);
  join(store, event, vip, 'Emeka', 1);
  assert.equal(store.waitlistsByTier.get(tier.id).size, 1);
  assert.equal(store.waitlistsByTier.get(vip.id).size, 1);
  assert.equal(store.waitlistsByTier.get(vip.id).peek().attendeeName, 'Emeka');
});

test('waitlist: an unknown tier is NOT_FOUND and nothing is saved', () => {
  const { store, event } = eventWithSeats(1);
  assert.equal(code(() => joinWaitlist(store, { eventId: event.id, tierId: 'nope', attendeeName: 'Dara' })), 'NOT_FOUND');
  assert.equal(store.waitlistsByTier.size, 0);
});

test('waitlist: a missing tierId, bad name or bad quantity is VALIDATION', () => {
  const { store, event, tier } = eventWithSeats(1);
  assert.equal(code(() => joinWaitlist(store, { eventId: event.id, attendeeName: 'Dara' })), 'VALIDATION');
  assert.equal(code(() => join(store, event, tier, '  ', 1)), 'VALIDATION');
  for (const q of [0, -1, 1.5, 11, '2']) {
    assert.equal(code(() => join(store, event, tier, 'Dara', q)), 'VALIDATION', `quantity ${q}`);
  }
  assert.equal(store.waitlistsByTier.size, 0);
});

test('waitlist: a tier from a different event is NOT_FOUND', () => {
  const { store, event } = eventWithSeats(1);
  const other = createEvent(store, { ...base, title: 'Abuja Jazz Night' });
  const otherTier = addTier(store, other.id, { name: 'General', priceCents: 500000, capacity: 5 });
  assert.equal(code(() => join(store, event, otherTier, 'Dara', 1)), 'NOT_FOUND');
});
