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
import { createCheckinService } from '../src/services/checkinService.js';
import { createTicketCodeService } from '../src/services/ticketCodeService.js';
import { createRateLimiter } from '../src/lib/rateLimit.js';
import { signTicket } from '../src/lib/ticketToken.js';

// Build 9: S14 (staff check people in) and S15 (forged and repeated scans rejected).

const TOKEN_SECRET = 'a-test-secret-1234567890';
const TICKET_SECRET = 'a-different-ticket-secret-123456';
let server;
let base;
let repos;

before(async () => {
  repos = createMemoryRepository();
  const router = new Router();
  registerApiRoutes(router, {
    eventService: createEventService({ repos }),
    bookingService: createBookingService({ repos, gateway: createMockPaymentGateway() }),
    authService: createAuthService({ repos, tokenSecret: TOKEN_SECRET }),
    checkinService: createCheckinService({ repos, ticketSecret: TICKET_SECRET }),
    ticketCodeService: createTicketCodeService({ ticketSecret: TICKET_SECRET }),
    rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60_000 }),
  });
  server = createApp({ publicDir: '.', router, logger: { error() {} } });
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function call(method, path, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

async function signUp(email, role = 'attendee') {
  return (await call('POST', '/api/auth/signup', { body: { email, password: 'password123', role } })).body;
}

async function paidBooking() {
  const org = await signUp(`org-${Math.random()}@test.example`, 'organizer');
  const att = await signUp(`att-${Math.random()}@test.example`);
  const event = (await call('POST', '/api/events', {
    token: org.token, body: { title: 'Check-in Night', city: 'Lagos', startsAt: '2026-12-31T20:00:00Z' },
  })).body;
  const tier = (await call('POST', `/api/events/${event.id}/tiers`, {
    token: org.token, body: { name: 'General', priceCents: 1000, capacity: 5 },
  })).body;
  await call('POST', `/api/events/${event.id}/publish`, { token: org.token });
  const booking = (await call('POST', '/api/bookings', {
    token: att.token, body: { eventId: event.id, tierId: tier.id, quantity: 1 },
  })).body;
  await call('POST', `/api/bookings/${booking.reference}/pay`, { token: att.token });
  const { code } = (await call('GET', `/api/bookings/${booking.reference}/ticket-code`, { token: att.token })).body;
  return { event, booking, code, att, org };
}

test('S14: staff can check in a valid code for a paid booking', async () => {
  const { booking, code } = await paidBooking();
  const staff = await signUp('staff-ok@test.example', 'staff');
  const res = await call('POST', '/api/checkin', { token: staff.token, body: { code } });
  assert.equal(res.status, 200);
  assert.equal(res.body.reference, booking.reference);
  assert.ok(typeof res.body.checkedInAt === 'string');
});

test('S14: an attendee account cannot use check-in (FORBIDDEN)', async () => {
  const { code, att } = await paidBooking();
  const res = await call('POST', '/api/checkin', { token: att.token, body: { code } });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'FORBIDDEN');
});

test('S14: a code for a different event is rejected when eventId is given', async () => {
  const first = await paidBooking();
  const second = await paidBooking();
  const staff = await signUp('staff-wrong-event@test.example', 'staff');
  const res = await call('POST', '/api/checkin', { token: staff.token, body: { code: first.code, eventId: second.event.id } });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'INVALID_TICKET');
});

test('S15: an edited or made-up code is rejected as invalid', async () => {
  const staff = await signUp('staff-forge@test.example', 'staff');
  const { code } = await paidBooking();
  const [payload] = code.split('.');
  const forgedPayload = Buffer.from(JSON.stringify({ r: 'ZZZZ9999', i: 1 })).toString('base64url');
  for (const bad of ['not-a-code', 'a.b.c', `${forgedPayload}.${code.split('.')[1]}`, `${payload}.wrong-signature`]) {
    const res = await call('POST', '/api/checkin', { token: staff.token, body: { code: bad } });
    assert.equal(res.status, 400, bad);
    assert.equal(res.body.error.code, 'INVALID_TICKET');
  }
});

test('S15: a code signed with the wrong secret is rejected', async () => {
  const { booking } = await paidBooking();
  const staff = await signUp('staff-wrong-secret@test.example', 'staff');
  const foreignCode = signTicket(booking.reference, 'totally-different-secret-12345');
  const res = await call('POST', '/api/checkin', { token: staff.token, body: { code: foreignCode } });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'INVALID_TICKET');
});

// Build 8 adds real cancel-a-paid-booking + refund logic; until it is merged we set the
// status directly through the repository to prove the check-in side rejects it either way.
test("S15: a cancelled booking's code is rejected", async () => {
  const staff = await signUp('staff-cancel@test.example', 'staff');
  const { booking, code } = await paidBooking();
  await repos.setBookingStatus(booking.reference, 'cancelled');
  const res = await call('POST', '/api/checkin', { token: staff.token, body: { code } });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'INVALID_TICKET');
});

test("S15: a refunded booking's code is rejected", async () => {
  const staff = await signUp('staff-refund@test.example', 'staff');
  const { booking, code } = await paidBooking();
  await repos.setBookingStatus(booking.reference, 'refunded');
  const res = await call('POST', '/api/checkin', { token: staff.token, body: { code } });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'INVALID_TICKET');
});

test("S15: a pending (unpaid) booking's code is INVALID_TICKET too", async () => {
  const org = await signUp(`org-${Math.random()}@test.example`, 'organizer');
  const att = await signUp(`att-${Math.random()}@test.example`);
  const staff = await signUp('staff-pending@test.example', 'staff');
  const event = (await call('POST', '/api/events', { token: org.token, body: { title: 'P', city: 'Lagos', startsAt: '2026-12-31T20:00:00Z' } })).body;
  const tier = (await call('POST', `/api/events/${event.id}/tiers`, { token: org.token, body: { name: 'G', priceCents: 100, capacity: 1 } })).body;
  await call('POST', `/api/events/${event.id}/publish`, { token: org.token });
  const booking = (await call('POST', '/api/bookings', { token: att.token, body: { eventId: event.id, tierId: tier.id, quantity: 1 } })).body;
  const code = signTicket(booking.reference, TICKET_SECRET);
  const res = await call('POST', '/api/checkin', { token: staff.token, body: { code } });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'INVALID_TICKET');
});

test('S15: a valid code already scanned is rejected as a duplicate, with the first time shown', async () => {
  const { code } = await paidBooking();
  const staff = await signUp('staff-dup@test.example', 'staff');
  const first = await call('POST', '/api/checkin', { token: staff.token, body: { code } });
  assert.equal(first.status, 200);
  const second = await call('POST', '/api/checkin', { token: staff.token, body: { code } });
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, 'DUPLICATE_SCAN');
  assert.equal(second.body.error.message.includes(first.body.checkedInAt), true);
});

test('S15: two staff scanning the same code at the same moment admit exactly one', async () => {
  const { code } = await paidBooking();
  const staff = await signUp('staff-race@test.example', 'staff');
  const results = await Promise.all(
    Array.from({ length: 20 }, () => call('POST', '/api/checkin', { token: staff.token, body: { code } })),
  );
  const admitted = results.filter((r) => r.status === 200);
  const duplicates = results.filter((r) => r.status === 409 && r.body.error.code === 'DUPLICATE_SCAN');
  assert.equal(admitted.length, 1);
  assert.equal(duplicates.length, 19);
});

test('ticket codes: only the owner can get one, and only for a paid booking', async () => {
  const { booking, att } = await paidBooking();
  const other = await signUp('other@test.example');
  const notYours = await call('GET', `/api/bookings/${booking.reference}/ticket-code`, { token: other.token });
  assert.equal(notYours.status, 403);

  const org2 = await signUp('org2@test.example', 'organizer');
  const ev2 = (await call('POST', '/api/events', { token: org2.token, body: { title: 'X', city: 'Lagos', startsAt: '2026-12-31T20:00:00Z' } })).body;
  const tier2 = (await call('POST', `/api/events/${ev2.id}/tiers`, { token: org2.token, body: { name: 'G', priceCents: 100, capacity: 1 } })).body;
  await call('POST', `/api/events/${ev2.id}/publish`, { token: org2.token });
  const unpaid = (await call('POST', '/api/bookings', { token: att.token, body: { eventId: ev2.id, tierId: tier2.id, quantity: 1 } })).body;
  const noCode = await call('GET', `/api/bookings/${unpaid.reference}/ticket-code`, { token: att.token });
  assert.equal(noCode.status, 409);
  assert.equal(noCode.body.error.code, 'INVALID_STATE');
});
