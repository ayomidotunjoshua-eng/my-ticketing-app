import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createWaitlistService } from '../src/services/waitlistService.js';
import { createSeatService } from '../src/services/seatService.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createFakeClock } from '../src/lib/clock.js';
import { runMaintenance } from '../src/jobs/maintenance.js';

// Build 8 rules, tested on the REAL database (in memory) with a clock the test controls.
// The services take a user id string, so these tests use plain ids like 'ada'.

const DAY = 24 * 60 * 60 * 1000;
const MIN = 60 * 1000;
const START = '2026-12-01T10:00:00.000Z';

// A fresh world for every test: new database, fake clock, an event that starts in N days.
async function setup({ capacity = 3, daysToEvent = 10 } = {}) {
  const db = openDatabase(':memory:');
  const repos = createSqliteRepository(db);
  const clock = createFakeClock(START);
  const refunds = [];
  const real = createMockPaymentGateway();
  const gateway = {
    charge: (input) => real.charge(input),
    async refund(input) {
      refunds.push(input.amountCents);
      return real.refund(input);
    },
  };
  const waitlistService = createWaitlistService({ repos, clock });
  const seatService = createSeatService({ waitlistService });
  const bookingService = createBookingService({
    repos,
    gateway,
    clock,
    onSeatsFreed: (tierId) => seatService.seatsFreed(tierId),
  });
  const eventService = createEventService({ repos });
  const startsAt = new Date(new Date(START).getTime() + daysToEvent * DAY).toISOString();
  const event = await eventService.createEvent('org', { title: 'Test Night', city: 'Lagos', venue: 'Hub', startsAt });
  const tier = await eventService.addTier('org', event.id, { name: 'General', priceCents: 10_000, capacity });
  await eventService.publishEvent('org', event.id);
  return { db, repos, clock, refunds, bookingService, waitlistService, event, tier };
}

const sold = (ctx) => ctx.db.prepare('SELECT sold FROM ticket_tiers WHERE id = ?').get(ctx.tier.id).sold;

const book = (ctx, user, quantity = 1) =>
  ctx.bookingService.book(user, { eventId: ctx.event.id, tierId: ctx.tier.id, quantity });

async function bookAndPay(ctx, user, quantity = 1) {
  const booking = await book(ctx, user, quantity);
  await ctx.bookingService.pay(user, booking.reference, {});
  return booking;
}

const join = (ctx, user) => ctx.waitlistService.join(user, { eventId: ctx.event.id, tierId: ctx.tier.id });

// ---------- S09: refunds ----------

test('S09: 10 days before: 100% refund and the seats are released once', async () => {
  const ctx = await setup({ daysToEvent: 10 });
  const booking = await bookAndPay(ctx, 'ada', 2);
  assert.equal(sold(ctx), 2);
  const preview = await ctx.bookingService.previewRefund('ada', booking.reference);
  assert.deepEqual(preview, { paid: true, percent: 100, refundCents: 20_000 });
  const result = await ctx.bookingService.cancel('ada', booking.reference);
  assert.equal(result.status, 'refunded');
  assert.equal(result.refundCents, 20_000);
  assert.deepEqual(ctx.refunds, [20_000]);
  assert.equal(sold(ctx), 0);
});

test('S09: 3 days before: 50% refund', async () => {
  const ctx = await setup({ daysToEvent: 3 });
  const booking = await bookAndPay(ctx, 'ada', 1);
  const result = await ctx.bookingService.cancel('ada', booking.reference);
  assert.equal(result.status, 'refunded');
  assert.equal(result.refundCents, 5_000);
  assert.deepEqual(ctx.refunds, [5_000]);
  assert.equal(sold(ctx), 0);
});

test('S09: 1 day before: nothing refunded, but the seats are still released', async () => {
  const ctx = await setup({ daysToEvent: 1 });
  const booking = await bookAndPay(ctx, 'ada', 1);
  const result = await ctx.bookingService.cancel('ada', booking.reference);
  assert.equal(result.status, 'cancelled');
  assert.equal(result.refundCents, 0);
  assert.deepEqual(ctx.refunds, []);
  assert.equal(sold(ctx), 0);
});

test('S09: cancelling twice is rejected and seats are not released twice', async () => {
  const ctx = await setup({ capacity: 3, daysToEvent: 10 });
  const ada = await bookAndPay(ctx, 'ada', 1);
  await book(ctx, 'bayo', 1); // bayo still holds 1 seat
  assert.equal(sold(ctx), 2);
  await ctx.bookingService.cancel('ada', ada.reference);
  await assert.rejects(() => ctx.bookingService.cancel('ada', ada.reference), { code: 'INVALID_TRANSITION' });
  assert.equal(sold(ctx), 1, "only ada's seat came back");
  assert.deepEqual(ctx.refunds, [10_000]);
});

test('S09: two cancel requests at the same moment: one wins, one refund, seats released once', async () => {
  const ctx = await setup({ capacity: 3, daysToEvent: 10 });
  const ada = await bookAndPay(ctx, 'ada', 1);
  await book(ctx, 'bayo', 1);
  const results = await Promise.allSettled([
    ctx.bookingService.cancel('ada', ada.reference),
    ctx.bookingService.cancel('ada', ada.reference),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
  assert.equal(ctx.refunds.length, 1);
  assert.equal(sold(ctx), 1);
});

test('S09: cancelling an unpaid booking frees its seats and refunds nothing', async () => {
  const ctx = await setup({ daysToEvent: 10 });
  const booking = await book(ctx, 'ada', 2);
  const result = await ctx.bookingService.cancel('ada', booking.reference);
  assert.equal(result.status, 'cancelled');
  assert.deepEqual(ctx.refunds, []);
  assert.equal(sold(ctx), 0);
});

test('S09: an event that has started cannot be refunded', async () => {
  const ctx = await setup({ daysToEvent: 1 });
  const booking = await bookAndPay(ctx, 'ada', 1);
  ctx.clock.advance(2 * DAY);
  await assert.rejects(() => ctx.bookingService.cancel('ada', booking.reference), { code: 'EVENT_STARTED' });
  assert.equal(sold(ctx), 1, 'a failed cancel changes nothing');
});

test("S09/S13: someone else's booking cannot be cancelled or previewed (FORBIDDEN)", async () => {
  const ctx = await setup({ daysToEvent: 10 });
  const booking = await bookAndPay(ctx, 'ada', 1);
  await assert.rejects(() => ctx.bookingService.cancel('bayo', booking.reference), { code: 'FORBIDDEN' });
  await assert.rejects(() => ctx.bookingService.previewRefund('bayo', booking.reference), { code: 'FORBIDDEN' });
  assert.equal(sold(ctx), 1);
  assert.deepEqual(ctx.refunds, []);
});

// ---------- S10: unpaid bookings expire ----------

test('S10: a pending booking older than the hold time is cancelled and its seats released', async () => {
  const ctx = await setup();
  const booking = await book(ctx, 'ada', 2);
  assert.equal(sold(ctx), 2);
  ctx.clock.advance(16 * MIN);
  const result = await runMaintenance(ctx);
  assert.equal(result.expiredBookings, 1);
  const saved = await ctx.repos.findBooking(booking.reference);
  assert.equal(saved.status, 'cancelled');
  assert.equal(saved.cancelReason, 'expired');
  assert.equal(sold(ctx), 0);
  // running the job again changes nothing
  assert.equal((await runMaintenance(ctx)).expiredBookings, 0);
  assert.equal(sold(ctx), 0);
});

test('S10: paying an expired booking is rejected with BOOKING_EXPIRED', async () => {
  const ctx = await setup();
  const booking = await book(ctx, 'ada', 1);
  ctx.clock.advance(16 * MIN);
  await runMaintenance(ctx);
  await assert.rejects(() => ctx.bookingService.pay('ada', booking.reference, {}), { code: 'BOOKING_EXPIRED' });
});

test('S10: a booking that is old but not yet cleaned up cannot be paid either', async () => {
  const ctx = await setup();
  const booking = await book(ctx, 'ada', 1);
  ctx.clock.advance(16 * MIN); // the job has NOT run
  await assert.rejects(() => ctx.bookingService.pay('ada', booking.reference, {}), { code: 'BOOKING_EXPIRED' });
  assert.equal(sold(ctx), 0);
});

test('S10: a booking that is still young is left alone', async () => {
  const ctx = await setup();
  await book(ctx, 'ada', 1);
  ctx.clock.advance(5 * MIN);
  assert.equal((await runMaintenance(ctx)).expiredBookings, 0);
  assert.equal(sold(ctx), 1);
});

test('S10: a paid booking never expires', async () => {
  const ctx = await setup();
  const booking = await bookAndPay(ctx, 'ada', 1);
  ctx.clock.advance(60 * MIN);
  assert.equal((await runMaintenance(ctx)).expiredBookings, 0);
  assert.equal((await ctx.repos.findBooking(booking.reference)).status, 'paid');
  assert.equal(sold(ctx), 1);
});

test('S10: an unpaid booking shows when its hold ends (expiresAt), so the page can count down', async () => {
  const ctx = await setup();
  const booking = await book(ctx, 'ada', 1);
  assert.equal(booking.expiresAt, new Date(new Date(START).getTime() + 15 * MIN).toISOString());
  const paid = await ctx.bookingService.pay('ada', booking.reference, {});
  assert.equal(paid.status, 'paid');
});

// ---------- S11: joining the waitlist ----------

test('S11: joining a sold-out tier puts you at the end of the line', async () => {
  const ctx = await setup({ capacity: 1 });
  await bookAndPay(ctx, 'owner', 1);
  const first = await join(ctx, 'A');
  const second = await join(ctx, 'B');
  assert.equal(first.status, 'waiting');
  assert.equal(second.status, 'waiting');
  assert.equal((await ctx.waitlistService.mine('A')).length, 1);
  assert.equal((await ctx.waitlistService.mine('B')).length, 1);
});

test('S11: a tier that still has seats cannot be waitlisted (NOT_SOLD_OUT)', async () => {
  const ctx = await setup({ capacity: 3 });
  await assert.rejects(() => join(ctx, 'A'), { code: 'NOT_SOLD_OUT' });
});

test('S11: joining twice is rejected (ALREADY_ON_WAITLIST)', async () => {
  const ctx = await setup({ capacity: 1 });
  await bookAndPay(ctx, 'owner', 1);
  await join(ctx, 'A');
  await assert.rejects(() => join(ctx, 'A'), { code: 'ALREADY_ON_WAITLIST' });
});

// ---------- S12: offers in order, with a time limit ----------

async function soldOutWithLine(ctx) {
  const owner = await bookAndPay(ctx, 'owner', 1);
  await join(ctx, 'A');
  await join(ctx, 'B');
  await join(ctx, 'C');
  return owner;
}

test('S12: a freed seat is offered to A first (not B or C) and held for A', async () => {
  const ctx = await setup({ capacity: 1 });
  const owner = await soldOutWithLine(ctx);
  await ctx.bookingService.cancel('owner', owner.reference);
  const [a] = await ctx.waitlistService.mine('A');
  const [b] = await ctx.waitlistService.mine('B');
  const [c] = await ctx.waitlistService.mine('C');
  assert.equal(a.status, 'offered');
  assert.equal(a.offeredUntil, new Date(new Date(START).getTime() + 10 * MIN).toISOString());
  assert.equal(b.status, 'waiting');
  assert.equal(c.status, 'waiting');
  assert.equal(sold(ctx), 1, 'the seat is held for A, nobody else can book it');
  await assert.rejects(() => book(ctx, 'stranger', 1), { code: 'SOLD_OUT' });
});

test('S12: A accepts in time and gets a booking they can pay', async () => {
  const ctx = await setup({ capacity: 1 });
  const owner = await soldOutWithLine(ctx);
  await ctx.bookingService.cancel('owner', owner.reference);
  const [a] = await ctx.waitlistService.mine('A');
  const booking = await ctx.waitlistService.accept('A', a.id);
  assert.equal(booking.status, 'pending');
  assert.equal(booking.userId, 'A');
  assert.equal(sold(ctx), 1, 'the seat is not counted twice');
  const paid = await ctx.bookingService.pay('A', booking.reference, {});
  assert.equal(paid.status, 'paid');
  assert.equal((await ctx.waitlistService.mine('A')).length, 0, 'an accepted offer leaves the list');
});

test('S12: an offer that expires passes to B, and A can no longer accept', async () => {
  const ctx = await setup({ capacity: 1 });
  const owner = await soldOutWithLine(ctx);
  await ctx.bookingService.cancel('owner', owner.reference);
  const [a] = await ctx.waitlistService.mine('A');

  ctx.clock.advance(11 * MIN); // the offer time is 10 minutes
  const result = await runMaintenance(ctx);
  assert.equal(result.expiredOffers, 1);

  const [b] = await ctx.waitlistService.mine('B');
  assert.equal(b.status, 'offered');
  assert.equal((await ctx.waitlistService.mine('C'))[0].status, 'waiting');
  assert.equal(sold(ctx), 1, 'the seat moved from A to B, it was not released and lost');
  await assert.rejects(() => ctx.waitlistService.accept('A', a.id), { code: 'OFFER_EXPIRED' });
});

test('S12: an offer past its deadline is expired even if the job has not run yet', async () => {
  const ctx = await setup({ capacity: 1 });
  const owner = await soldOutWithLine(ctx);
  await ctx.bookingService.cancel('owner', owner.reference);
  const [a] = await ctx.waitlistService.mine('A');
  ctx.clock.advance(11 * MIN); // the job has NOT run
  await assert.rejects(() => ctx.waitlistService.accept('A', a.id), { code: 'OFFER_EXPIRED' });
  assert.equal((await ctx.waitlistService.mine('B'))[0].status, 'offered');
});

test('S12: the seat keeps moving down the line, and is released when nobody is left', async () => {
  const ctx = await setup({ capacity: 1 });
  const owner = await soldOutWithLine(ctx);
  await ctx.bookingService.cancel('owner', owner.reference);
  ctx.clock.advance(11 * MIN);
  await runMaintenance(ctx); // A expired, B offered
  ctx.clock.advance(11 * MIN);
  await runMaintenance(ctx); // B expired, C offered
  assert.equal((await ctx.waitlistService.mine('C'))[0].status, 'offered');
  assert.equal(sold(ctx), 1);
  ctx.clock.advance(11 * MIN);
  await runMaintenance(ctx); // C expired, nobody left
  assert.equal(sold(ctx), 0, 'with nobody left the seat is free again');
});

test('S12: an expired unpaid booking frees its seat for the waitlist too', async () => {
  const ctx = await setup({ capacity: 1 });
  await book(ctx, 'owner', 1); // never paid
  await join(ctx, 'A');
  ctx.clock.advance(16 * MIN);
  const result = await runMaintenance(ctx);
  assert.equal(result.expiredBookings, 1);
  assert.equal((await ctx.waitlistService.mine('A'))[0].status, 'offered');
  assert.equal(sold(ctx), 1);
});

test("S12/S13: someone else cannot accept your offer (FORBIDDEN)", async () => {
  const ctx = await setup({ capacity: 1 });
  const owner = await soldOutWithLine(ctx);
  await ctx.bookingService.cancel('owner', owner.reference);
  const [a] = await ctx.waitlistService.mine('A');
  await assert.rejects(() => ctx.waitlistService.accept('B', a.id), { code: 'FORBIDDEN' });
  await assert.rejects(() => ctx.waitlistService.accept('A', 'no-such-entry'), { code: 'NOT_FOUND' });
});

test('S12: a refund also offers the freed seat to the waitlist', async () => {
  const ctx = await setup({ capacity: 1, daysToEvent: 10 });
  const owner = await soldOutWithLine(ctx);
  const result = await ctx.bookingService.cancel('owner', owner.reference);
  assert.equal(result.status, 'refunded');
  assert.equal((await ctx.waitlistService.mine('A'))[0].status, 'offered');
});
