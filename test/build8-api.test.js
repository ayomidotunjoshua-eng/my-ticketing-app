import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/http/app.js';
import { Router } from '../src/http/router.js';
import { registerApiRoutes } from '../src/http/apiRoutes.js';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createFakeClock } from '../src/lib/clock.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createAuthService } from '../src/services/authService.js';
import { createWaitlistService } from '../src/services/waitlistService.js';
import { createSeatService } from '../src/services/seatService.js';
import { runMaintenance } from '../src/jobs/maintenance.js';

// The Build 8 routes, tested through the REAL server with REAL tokens (Build 7 login).
// The services use a fake clock, so the test can move time forward without waiting.

const DAY = 24 * 60 * 60 * 1000;
const MIN = 60 * 1000;
const START = '2026-12-01T10:00:00.000Z';
const inDays = (days) => new Date(new Date(START).getTime() + days * DAY).toISOString();

let server;
let base;
let db;
let clock;
let authService;
let bookingService;
let waitlistService;
const tokens = new Map();

before(async () => {
  db = openDatabase(':memory:');
  const repos = createSqliteRepository(db);
  clock = createFakeClock(START);
  authService = createAuthService({ repos, tokenSecret: 'a-test-secret-1234567890' });
  const gateway = createMockPaymentGateway();
  waitlistService = createWaitlistService({ repos, clock });
  const seatService = createSeatService({ waitlistService });
  bookingService = createBookingService({
    repos, gateway, clock, onSeatsFreed: (tierId) => seatService.seatsFreed(tierId),
  });
  const router = new Router();
  registerApiRoutes(router, {
    eventService: createEventService({ repos }),
    bookingService,
    authService,
    waitlistService,
  });
  server = createApp({ publicDir: '.', router, logger: { error() {} } });
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  db.close();
});

// Test users sign up once. Names that start with "organiser" are organizers.
async function tokenFor(name) {
  if (!tokens.has(name)) {
    const role = name.startsWith('organiser') ? 'organizer' : 'attendee';
    const result = await authService.signup({ email: `${name}@test.example`, password: 'password123', role });
    tokens.set(name, result.token);
  }
  return tokens.get(name);
}

async function call(method, path, { user, body } = {}) {
  const headers = {};
  if (user) headers.Authorization = `Bearer ${await tokenFor(user)}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

let counter = 0;
async function liveEvent({ capacity = 1, days = 10 } = {}) {
  counter += 1;
  const event = (await call('POST', '/api/events', {
    user: 'organiser-1',
    body: { title: `Night ${counter}`, city: 'Lagos', venue: 'Hub', startsAt: inDays(days) },
  })).body;
  const tier = (await call('POST', `/api/events/${event.id}/tiers`, {
    user: 'organiser-1', body: { name: 'General', priceCents: 10_000, capacity },
  })).body;
  await call('POST', `/api/events/${event.id}/publish`, { user: 'organiser-1' });
  return { event, tier };
}

const book = (user, { event, tier }, quantity = 1) =>
  call('POST', '/api/bookings', { user, body: { eventId: event.id, tierId: tier.id, quantity } });
const pay = (user, reference) => call('POST', `/api/bookings/${reference}/pay`, { user, body: {} });
const joinList = (user, { event, tier }) =>
  call('POST', '/api/waitlist', { user, body: { eventId: event.id, tierId: tier.id } });
// A user can be on several waitlists, so pick the entry for ONE tier.
async function entryFor(user, { tier }) {
  const { entries } = (await call('GET', '/api/waitlist/mine', { user })).body;
  return entries.find((e) => e.tierId === tier.id);
}
const seatsSold = (tier) => db.prepare('SELECT sold FROM ticket_tiers WHERE id = ?').get(tier.id).sold;

test('refund: the page can preview it, then cancel pays it back, and a second cancel is rejected', async () => {
  const live = await liveEvent({ capacity: 2, days: 10 });
  const booking = (await book('ada', live, 2)).body;
  assert.ok(booking.expiresAt, 'an unpaid booking says when its hold ends');
  await pay('ada', booking.reference);

  const preview = await call('GET', `/api/bookings/${booking.reference}/refund-preview`, { user: 'ada' });
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.body, { paid: true, percent: 100, refundCents: 20_000 });

  const cancelled = await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: 'ada' });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, 'refunded');
  assert.equal(cancelled.body.refundCents, 20_000);
  assert.equal(seatsSold(live.tier), 0);

  const again = await call('POST', `/api/bookings/${booking.reference}/cancel`, { user: 'ada' });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'INVALID_TRANSITION');
  assert.equal(seatsSold(live.tier), 0);

  const listed = await call('GET', '/api/bookings', { user: 'ada' });
  const mine = listed.body.bookings.find((b) => b.reference === booking.reference);
  assert.equal(mine.status, 'refunded');
  assert.equal(mine.refundCents, 20_000);
});

test('refund: another attendee gets FORBIDDEN, and no token gets UNAUTHENTICATED', async () => {
  const live = await liveEvent({ capacity: 2, days: 10 });
  const booking = (await book('ada', live, 1)).body;
  await pay('ada', booking.reference);
  for (const [method, path] of [
    ['GET', `/api/bookings/${booking.reference}/refund-preview`],
    ['POST', `/api/bookings/${booking.reference}/cancel`],
  ]) {
    const other = await call(method, path, { user: 'bayo' });
    assert.equal(other.status, 403, path);
    assert.equal(other.body.error.code, 'FORBIDDEN', path);
    const anon = await call(method, path);
    assert.equal(anon.status, 401, path);
    assert.equal(anon.body.error.code, 'UNAUTHENTICATED', path);
  }
  assert.equal(seatsSold(live.tier), 1, 'nothing changed');
});

test('expiry: an old unpaid booking is cancelled by the job and cannot be paid (BOOKING_EXPIRED)', async () => {
  const live = await liveEvent({ capacity: 1, days: 10 });
  const booking = (await book('ada', live, 1)).body;
  clock.advance(16 * MIN);
  const result = await runMaintenance({ bookingService, waitlistService });
  assert.ok(result.expiredBookings >= 1);
  const res = await pay('ada', booking.reference);
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'BOOKING_EXPIRED');
  assert.equal(seatsSold(live.tier), 0);
});

test('waitlist: needs a login, a sold-out tier, and refuses a second join', async () => {
  const live = await liveEvent({ capacity: 1, days: 10 });

  const anon = await call('POST', '/api/waitlist', { body: { eventId: live.event.id, tierId: live.tier.id } });
  assert.equal(anon.status, 401);

  const early = await joinList('ada', live);
  assert.equal(early.status, 409);
  assert.equal(early.body.error.code, 'NOT_SOLD_OUT');

  const holder = (await book('holder', live, 1)).body;
  await pay('holder', holder.reference);

  const joined = await joinList('ada', live);
  assert.equal(joined.status, 201);
  assert.equal(joined.body.status, 'waiting');
  assert.equal(joined.body.userId, (await authService.authenticate(await tokenFor('ada'))).id);

  const twice = await joinList('ada', live);
  assert.equal(twice.status, 409);
  assert.equal(twice.body.error.code, 'ALREADY_ON_WAITLIST');
});

test('waitlist: the first person gets the freed seat, accepts, and pays; the second person only waits', async () => {
  const live = await liveEvent({ capacity: 1, days: 10 });
  const holder = (await book('holder', live, 1)).body;
  await pay('holder', holder.reference);
  await joinList('ada', live);
  await joinList('bayo', live);

  // the holder cancels 10 days out: refunded, and the seat is offered to ada (first in line)
  await call('POST', `/api/bookings/${holder.reference}/cancel`, { user: 'holder' });
  const adaEntry = await entryFor('ada', live);
  const bayoEntry = await entryFor('bayo', live);
  assert.equal(adaEntry.status, 'offered');
  assert.ok(adaEntry.offeredUntil, 'an offer says when it ends, for the countdown');
  assert.equal(bayoEntry.status, 'waiting');

  // bayo cannot take ada's offer
  const stolen = await call('POST', `/api/waitlist/${adaEntry.id}/accept`, { user: 'bayo' });
  assert.equal(stolen.status, 403);
  assert.equal(stolen.body.error.code, 'FORBIDDEN');

  // ada accepts and pays
  const accepted = await call('POST', `/api/waitlist/${adaEntry.id}/accept`, { user: 'ada' });
  assert.equal(accepted.status, 201);
  assert.equal(accepted.body.status, 'pending');
  const paid = await pay('ada', accepted.body.reference);
  assert.equal(paid.body.status, 'paid');
  assert.equal(seatsSold(live.tier), 1);
});

test('waitlist: an offer that is not accepted in time passes on, and the old offer is OFFER_EXPIRED', async () => {
  const live = await liveEvent({ capacity: 1, days: 10 });
  const holder = (await book('holder', live, 1)).body;
  await pay('holder', holder.reference);
  await joinList('ada', live);
  await joinList('bayo', live);
  await call('POST', `/api/bookings/${holder.reference}/cancel`, { user: 'holder' });
  const adaOffer = await entryFor('ada', live);
  assert.equal(adaOffer.status, 'offered');

  clock.advance(11 * MIN);
  await runMaintenance({ bookingService, waitlistService });

  const late = await call('POST', `/api/waitlist/${adaOffer.id}/accept`, { user: 'ada' });
  assert.equal(late.status, 409);
  assert.equal(late.body.error.code, 'OFFER_EXPIRED');
  assert.equal((await entryFor('bayo', live)).status, 'offered');
  assert.equal(seatsSold(live.tier), 1, 'the seat is still held, now for bayo');
});
