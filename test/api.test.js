import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/http/app.js';
import { Router } from '../src/http/router.js';
import { registerApiRoutes } from '../src/http/apiRoutes.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createAuthService } from '../src/services/authService.js';

// These tests start the REAL server on a free port and talk to it with fetch.

let server;
let base;
let authService;
const tokens = new Map(); // test user name -> token
let charges; // how many times the pretend card company was asked to charge
let refunds; // the amounts (in cents) the pretend card company was asked to pay back
const quietLogger = { error() {} };

before(async () => {
  const repos = createMemoryRepository();
  const realGateway = createMockPaymentGateway();
  charges = 0;
  refunds = [];
  const gateway = {
    async charge(input) {
      charges += 1;
      return realGateway.charge(input);
    },
    async refund(input) {
      refunds.push(input.amountCents);
      return realGateway.refund(input);
    },
  };
  authService = createAuthService({ repos, tokenSecret: 'a-test-secret-1234567890' });
  const router = new Router();
  registerApiRoutes(router, {
    eventService: createEventService({ repos }),
    bookingService: createBookingService({ repos, gateway }),
    authService,
  });
  server = createApp({ publicDir: '.', router, logger: quietLogger });
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

// Test users sign up once, the first time a test uses their name.
// Names that start with "organiser" are organizers; everyone else is an attendee.
async function tokenFor(name) {
  if (!tokens.has(name)) {
    const role = name.startsWith('organiser') ? 'organizer' : 'attendee';
    const result = await authService.signup({ email: `${name}@test.example`, password: 'password123', role });
    tokens.set(name, { token: result.token, id: result.user.id });
  }
  return tokens.get(name).token;
}

async function call(method, path, { user, body, raw } = {}) {
  const headers = {};
  if (user) headers.Authorization = `Bearer ${await tokenFor(user)}`;
  let payload;
  if (raw !== undefined) {
    payload = raw;
    headers['Content-Type'] = 'application/json';
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${base}${path}`, { method, headers, body: payload });
  return { status: res.status, body: await res.json() };
}

let counter = 0;
function eventBody(overrides = {}) {
  counter += 1;
  return {
    title: `Test Event ${counter}`, city: 'Lagos', venue: 'Yaba Hub', startsAt: '2026-12-05T17:00:00Z', ...overrides,
  };
}

async function makeEvent(overrides = {}) {
  const res = await call('POST', '/api/events', { user: 'organiser-1', body: eventBody(overrides) });
  assert.equal(res.status, 201);
  return res.body;
}

async function makeTier(eventId, overrides = {}) {
  const res = await call('POST', `/api/events/${eventId}/tiers`, {
    user: 'organiser-1', body: { name: 'General', priceCents: 500_000, capacity: 3, ...overrides },
  });
  assert.equal(res.status, 201);
  return res.body;
}

// A published event with one tier, ready to book.
async function makeLiveEvent({ capacity = 3, priceCents = 500_000, ...overrides } = {}) {
  const event = await makeEvent(overrides);
  const tier = await makeTier(event.id, { capacity, priceCents });
  const published = await call('POST', `/api/events/${event.id}/publish`, { user: 'organiser-1' });
  assert.equal(published.status, 200);
  return { event, tier };
}

async function book(user, eventId, tierId, quantity) {
  return call('POST', '/api/bookings', { user, body: { eventId, tierId, quantity } });
}

async function seatsLeftFor(eventId) {
  const res = await call('GET', '/api/events?q=&sort=date');
  return res.body.events.find((e) => e.id === eventId).seatsLeft;
}

test('the whole story: create, tier, publish, search, book, pay', async () => {
  const created = await call('POST', '/api/events', { user: 'organiser-1', body: eventBody({ title: 'Story Night' }) });
  assert.equal(created.status, 201);
  assert.equal(created.body.status, 'draft');
  assert.equal(created.body.organizerId, tokens.get('organiser-1').id);

  const tier = await call('POST', `/api/events/${created.body.id}/tiers`, {
    user: 'organiser-1', body: { name: 'General', priceCents: 500_000, capacity: 3 },
  });
  assert.equal(tier.status, 201);
  assert.equal(tier.body.sold, 0);
  assert.equal(tier.body.seatsLeft, 3);

  const published = await call('POST', `/api/events/${created.body.id}/publish`, { user: 'organiser-1' });
  assert.equal(published.status, 200);
  assert.equal(published.body.status, 'published');

  const search = await call('GET', '/api/events?q=story');
  assert.equal(search.status, 200);
  assert.deepEqual(search.body.events.map((e) => e.title), ['Story Night']);

  const booked = await book('ada', created.body.id, tier.body.id, 2);
  assert.equal(booked.status, 201);
  assert.equal(booked.body.status, 'pending');
  assert.equal(booked.body.totalCents, 1_000_000);
  assert.equal(booked.body.quantity, 2);

  const paid = await call('POST', `/api/bookings/${booked.body.reference}/pay`, { user: 'ada' });
  assert.equal(paid.status, 200);
  assert.equal(paid.body.status, 'paid');
  assert.equal(paid.body.reference, booked.body.reference);
});

test('every error has the standard shape', async () => {
  const res = await call('POST', '/api/events', { user: 'organiser-1', body: {} });
  assert.equal(res.status, 400);
  assert.deepEqual(Object.keys(res.body), ['error']);
  assert.equal(res.body.error.code, 'VALIDATION');
  assert.equal(typeof res.body.error.message, 'string');
});

test('who is asking: no token is UNAUTHENTICATED (401)', async () => {
  const res = await call('POST', '/api/events', { body: eventBody() });
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'UNAUTHENTICATED');
});

test('the organizer comes from the token, never from the body', async () => {
  const res = await call('POST', '/api/events', {
    user: 'organiser-1', body: eventBody({ organizerId: 'someone-else' }),
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.organizerId, tokens.get('organiser-1').id);
});

test('create event: missing title, bad date and broken JSON are 400', async () => {
  const noTitle = await call('POST', '/api/events', { user: 'organiser-1', body: eventBody({ title: undefined }) });
  assert.equal(noTitle.status, 400);
  assert.equal(noTitle.body.error.code, 'VALIDATION');
  const badDate = await call('POST', '/api/events', { user: 'organiser-1', body: eventBody({ startsAt: 'not a date' }) });
  assert.equal(badDate.status, 400);
  const numberTitle = await call('POST', '/api/events', { user: 'organiser-1', body: eventBody({ title: 42 }) });
  assert.equal(numberTitle.status, 400);
  const broken = await call('POST', '/api/events', { user: 'organiser-1', raw: '{broken' });
  assert.equal(broken.status, 400);
  assert.equal(broken.body.error.code, 'INVALID_JSON');
  const noBody = await call('POST', '/api/events', { user: 'organiser-1' });
  assert.equal(noBody.status, 400);
  assert.equal(noBody.body.error.code, 'VALIDATION');
});

test('add tier: decimal price, bad capacity, unknown event and repeated name', async () => {
  const event = await makeEvent();
  const path = `/api/events/${event.id}/tiers`;
  const decimal = await call('POST', path, { user: 'organiser-1', body: { name: 'VIP', priceCents: 125.5, capacity: 5 } });
  assert.equal(decimal.status, 400);
  assert.equal(decimal.body.error.code, 'VALIDATION');
  const zero = await call('POST', path, { user: 'organiser-1', body: { name: 'VIP', priceCents: 100, capacity: 0 } });
  assert.equal(zero.status, 400);
  const unknown = await call('POST', '/api/events/nope/tiers', { user: 'organiser-1', body: { name: 'VIP', priceCents: 100, capacity: 5 } });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'NOT_FOUND');
  await makeTier(event.id, { name: 'Regular' });
  const repeat = await call('POST', path, { user: 'organiser-1', body: { name: 'regular', priceCents: 100, capacity: 5 } });
  assert.equal(repeat.status, 409);
  assert.equal(repeat.body.error.code, 'CONFLICT');
});

test('publish: no tiers, unknown event and already published', async () => {
  const empty = await makeEvent();
  const noTiers = await call('POST', `/api/events/${empty.id}/publish`, { user: 'organiser-1' });
  assert.equal(noTiers.status, 409);
  assert.equal(noTiers.body.error.code, 'INVALID_STATE');
  const unknown = await call('POST', '/api/events/nope/publish', { user: 'organiser-1' });
  assert.equal(unknown.status, 404);
  const { event } = await makeLiveEvent();
  const again = await call('POST', `/api/events/${event.id}/publish`, { user: 'organiser-1' });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'INVALID_STATE');
});

test('search: drafts are hidden; filter by city, price and availability; sort', async () => {
  const draft = await makeEvent({ title: 'Zeta Draft Party', city: 'Zetaville' });
  const cheap = await makeLiveEvent({ title: 'Zeta Cheap Show', city: 'Zetaville', priceCents: 1000, startsAt: '2027-01-01T10:00:00Z' });
  await makeLiveEvent({ title: 'Zeta Pricey Show', city: 'Zetaville', priceCents: 900_000, startsAt: '2026-11-01T10:00:00Z' });
  const full = await makeLiveEvent({ title: 'Zeta Full Show', city: 'Zetaville', capacity: 1, priceCents: 5000 });
  assert.equal((await book('x', full.event.id, full.tier.id, 1)).status, 201);

  const all = await call('GET', '/api/events?city=zetaville');
  assert.equal(all.status, 200);
  const titles = all.body.events.map((e) => e.title);
  assert.ok(!titles.includes(draft.title), 'a draft is not on the public list');
  assert.equal(titles.length, 3);
  assert.equal(titles[0], 'Zeta Pricey Show', 'default sort is by date, earliest first');

  const byPrice = await call('GET', '/api/events?city=ZETAVILLE&sort=price');
  assert.deepEqual(byPrice.body.events.map((e) => e.title), ['Zeta Cheap Show', 'Zeta Full Show', 'Zeta Pricey Show']);

  const cappedPrice = await call('GET', '/api/events?city=zetaville&maxPriceCents=5000&sort=price');
  assert.deepEqual(cappedPrice.body.events.map((e) => e.title), ['Zeta Cheap Show', 'Zeta Full Show']);

  const available = await call('GET', '/api/events?city=zetaville&onlyAvailable=true');
  assert.ok(!available.body.events.map((e) => e.title).includes('Zeta Full Show'));
  assert.ok(available.body.events.map((e) => e.title).includes(cheap.event.title));
});

test('search: a bad sort, price or flag is VALIDATION (400)', async () => {
  for (const query of ['sort=colour', 'maxPriceCents=12.5', 'maxPriceCents=abc', 'onlyAvailable=maybe', 'from=not-a-date']) {
    const res = await call('GET', `/api/events?${query}`);
    assert.equal(res.status, 400, query);
    assert.equal(res.body.error.code, 'VALIDATION', query);
  }
});

test('book: a draft event cannot be booked (INVALID_STATE)', async () => {
  const event = await makeEvent();
  const tier = await makeTier(event.id);
  const res = await book('ada', event.id, tier.id, 1);
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'INVALID_STATE');
});

test('book: bad quantity, unknown event or tier, missing ids', async () => {
  const { event, tier } = await makeLiveEvent();
  for (const quantity of [-5, 0, 2.5, 11, '2', undefined]) {
    const res = await book('ada', event.id, tier.id, quantity);
    assert.equal(res.status, 400, String(quantity));
    assert.equal(res.body.error.code, 'VALIDATION', String(quantity));
  }
  assert.equal((await book('ada', 'nope', tier.id, 1)).status, 404);
  assert.equal((await book('ada', event.id, 'nope', 1)).status, 404);
  assert.equal((await book('ada', undefined, tier.id, 1)).status, 400);
  assert.equal((await book('ada', event.id, undefined, 1)).status, 400);
  assert.equal(await seatsLeftFor(event.id), 3, 'failed bookings change nothing');
});

test('book: asking for more seats than are left is SOLD_OUT and changes nothing', async () => {
  const { event, tier } = await makeLiveEvent({ capacity: 3 });
  assert.equal((await book('ada', event.id, tier.id, 2)).status, 201);
  const refused = await book('bayo', event.id, tier.id, 2);
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.code, 'SOLD_OUT');
  assert.equal(await seatsLeftFor(event.id), 1);
  assert.equal((await book('bayo', event.id, tier.id, 1)).status, 201);
  assert.equal(await seatsLeftFor(event.id), 0);
});

test('pay: a declined card leaves the booking pending, and a retry works', async () => {
  const { event, tier } = await makeLiveEvent();
  const booking = (await book('ada', event.id, tier.id, 1)).body;
  const path = `/api/bookings/${booking.reference}/pay`;

  const declined = await call('POST', path, { user: 'ada', body: { decline: true } });
  assert.equal(declined.status, 402);
  assert.equal(declined.body.error.code, 'PAYMENT_DECLINED');

  const retry = await call('POST', path, { user: 'ada' });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.status, 'paid');
});

test('pay: a declined booking is still pending, so it can be cancelled', async () => {
  const { event, tier } = await makeLiveEvent({ capacity: 2 });
  const booking = (await book('ada', event.id, tier.id, 2)).body;
  await call('POST', `/api/bookings/${booking.reference}/pay`, { user: 'ada', body: { decline: true } });
  const cancelled = await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: 'ada' });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, 'cancelled');
});

test('pay: only the person who booked can pay (someone else gets FORBIDDEN)', async () => {
  const { event, tier } = await makeLiveEvent();
  const booking = (await book('ada', event.id, tier.id, 1)).body;
  const path = `/api/bookings/${booking.reference}/pay`;
  const bayo = await call('POST', path, { user: 'bayo' });
  assert.equal(bayo.status, 403);
  assert.equal(bayo.body.error.code, 'FORBIDDEN');
  const noUser = await call('POST', path);
  assert.equal(noUser.status, 401);
  const ada = await call('POST', path, { user: 'ada' });
  assert.equal(ada.status, 200);
});

test('pay: an unknown reference is NOT_FOUND', async () => {
  const res = await call('POST', '/api/bookings/NOPE1234/pay', { user: 'ada' });
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, 'NOT_FOUND');
});

test('pay: paying twice is rejected and the card is charged only once', async () => {
  const { event, tier } = await makeLiveEvent();
  const booking = (await book('ada', event.id, tier.id, 1)).body;
  const path = `/api/bookings/${booking.reference}/pay`;
  const before = charges;
  assert.equal((await call('POST', path, { user: 'ada' })).status, 200);
  const second = await call('POST', path, { user: 'ada' });
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, 'INVALID_TRANSITION');
  assert.equal(charges - before, 1, 'the card was charged exactly once');
});

test('pay: a cancelled booking cannot be paid (INVALID_TRANSITION) and is not charged', async () => {
  const { event, tier } = await makeLiveEvent();
  const booking = (await book('ada', event.id, tier.id, 1)).body;
  await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: 'ada' });
  const before = charges;
  const res = await call('POST', `/api/bookings/${booking.reference}/pay`, { user: 'ada' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'INVALID_TRANSITION');
  assert.equal(charges, before);
});

test('pay: decline must be true or false', async () => {
  const { event, tier } = await makeLiveEvent();
  const booking = (await book('ada', event.id, tier.id, 1)).body;
  const res = await call('POST', `/api/bookings/${booking.reference}/pay`, { user: 'ada', body: { decline: 'yes' } });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION');
});

test('cancel: an unpaid booking is cancelled and its seats come back', async () => {
  const { event, tier } = await makeLiveEvent({ capacity: 3 });
  const booking = (await book('ada', event.id, tier.id, 2)).body;
  assert.equal(await seatsLeftFor(event.id), 1);
  const res = await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: 'ada' });
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'cancelled');
  assert.equal(await seatsLeftFor(event.id), 3);
});

test('cancel: twice is rejected and seats are not given back twice', async () => {
  const { event, tier } = await makeLiveEvent({ capacity: 3 });
  const booking = (await book('ada', event.id, tier.id, 2)).body;
  const path = `/api/bookings/${booking.reference}/cancel`;
  assert.equal((await call('POST', path, { user: 'ada' })).status, 200);
  const again = await call('POST', path, { user: 'ada' });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'INVALID_TRANSITION');
  assert.equal(await seatsLeftFor(event.id), 3);
});

// Build 8: a paid booking CAN be cancelled now, and the refund depends on how far away the event is.
const DAY = 24 * 60 * 60 * 1000;
const inDays = (days) => new Date(Date.now() + days * DAY).toISOString();

test('cancel: a paid booking 10 days before the event is refunded in full and the seats come back', async () => {
  const { event, tier } = await makeLiveEvent({ capacity: 3, startsAt: inDays(10) });
  const booking = (await book('ada', event.id, tier.id, 2)).body;
  await call('POST', `/api/bookings/${booking.reference}/pay`, { user: 'ada' });
  assert.equal(await seatsLeftFor(event.id), 1);
  const sentBefore = refunds.length;
  const res = await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: 'ada' });
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'refunded');
  assert.equal(res.body.refundCents, 1_000_000);
  assert.equal(refunds.length - sentBefore, 1);
  assert.equal(await seatsLeftFor(event.id), 3);
  // cancelling again is rejected and releases nothing more
  const again = await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: 'ada' });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'INVALID_TRANSITION');
  assert.equal(await seatsLeftFor(event.id), 3);
});

test('cancel: 3 days before the event the refund is 50%, and the page can preview it first', async () => {
  const { event, tier } = await makeLiveEvent({ capacity: 3, startsAt: inDays(3) });
  const booking = (await book('ada', event.id, tier.id, 1)).body;
  await call('POST', `/api/bookings/${booking.reference}/pay`, { user: 'ada' });
  const preview = await call('GET', `/api/bookings/${booking.reference}/refund-preview`, { user: 'ada' });
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.body, { paid: true, percent: 50, refundCents: 250_000 });
  const res = await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: 'ada' });
  assert.equal(res.body.refundCents, 250_000);
});

test('cancel: 1 day before the event nothing is refunded, but the seats are still released', async () => {
  const { event, tier } = await makeLiveEvent({ capacity: 3, startsAt: inDays(1) });
  const booking = (await book('ada', event.id, tier.id, 1)).body;
  await call('POST', `/api/bookings/${booking.reference}/pay`, { user: 'ada' });
  const sentBefore = refunds.length;
  const res = await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: 'ada' });
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'cancelled');
  assert.equal(res.body.refundCents, 0);
  assert.equal(refunds.length, sentBefore);
  assert.equal(await seatsLeftFor(event.id), 3);
});

test('cancel: an event that has already started cannot be refunded (EVENT_STARTED)', async () => {
  const { event, tier } = await makeLiveEvent({ capacity: 3, startsAt: inDays(-1) });
  const booking = (await book('ada', event.id, tier.id, 1)).body;
  await call('POST', `/api/bookings/${booking.reference}/pay`, { user: 'ada' });
  const res = await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: 'ada' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'EVENT_STARTED');
});

test('cancel: someone else cannot cancel your booking', async () => {
  const { event, tier } = await makeLiveEvent();
  const booking = (await book('ada', event.id, tier.id, 1)).body;
  const res = await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: 'bayo' });
  assert.equal(res.status, 403);
  assert.equal(await seatsLeftFor(event.id), 2);
});
