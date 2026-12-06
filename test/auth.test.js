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
import { signToken } from '../src/lib/token.js';
import { hashPassword, verifyPassword } from '../src/lib/password.js';

// Build 7: S01 (sign up and log in) and S13 (private data), through the real server.

const SECRET = 'a-test-secret-1234567890';
let server;
let base;
let repos;

before(async () => {
  repos = createMemoryRepository();
  const router = new Router();
  registerApiRoutes(router, {
    eventService: createEventService({ repos }),
    bookingService: createBookingService({ repos, gateway: createMockPaymentGateway() }),
    authService: createAuthService({ repos, tokenSecret: SECRET }),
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

async function signUp(email, role = 'attendee', password = 'password123') {
  const res = await call('POST', '/api/auth/signup', { body: { email, password, role } });
  assert.equal(res.status, 201);
  return res.body; // { token, user }
}

async function liveEvent(organizerToken) {
  const event = (await call('POST', '/api/events', {
    token: organizerToken, body: { title: 'Auth Night', city: 'Lagos', venue: 'Hub', startsAt: '2026-12-05T17:00:00Z' },
  })).body;
  const tier = (await call('POST', `/api/events/${event.id}/tiers`, {
    token: organizerToken, body: { name: 'General', priceCents: 1000, capacity: 5 },
  })).body;
  await call('POST', `/api/events/${event.id}/publish`, { token: organizerToken });
  return { event, tier };
}

test('S01: signup returns a token and an attendee account, and never the password', async () => {
  const res = await call('POST', '/api/auth/signup', { body: { email: 'new@test.example', password: 'password123' } });
  assert.equal(res.status, 201);
  assert.equal(res.body.user.role, 'attendee');
  assert.equal(typeof res.body.token, 'string');
  const text = JSON.stringify(res.body);
  assert.ok(!text.includes('password123') && !text.includes('scrypt$'));
});

test('S01: the password is stored only as a hash', async () => {
  await signUp('hashed@test.example');
  const user = await repos.findUserByEmail('hashed@test.example');
  assert.notEqual(user.passwordHash, 'password123');
  assert.ok(user.passwordHash.startsWith('scrypt$'));
  assert.equal(await verifyPassword('password123', user.passwordHash), true);
  assert.equal(await verifyPassword('wrong-password', user.passwordHash), false);
  assert.notEqual(await hashPassword('same'), await hashPassword('same')); // random salt
});

test('S01: a repeated email is EMAIL_TAKEN (even with different capitals)', async () => {
  await signUp('dup@test.example');
  const res = await call('POST', '/api/auth/signup', { body: { email: 'DUP@test.example', password: 'password123' } });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'EMAIL_TAKEN');
});

test('S01: bad signups are VALIDATION (short password, bad email, unknown role)', async () => {
  for (const body of [
    { email: 'a@test.example', password: 'short' },
    { email: 'not-an-email', password: 'password123' },
    { email: 'b@test.example', password: 'password123', role: 'admin' },
  ]) {
    const res = await call('POST', '/api/auth/signup', { body });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION');
  }
});

test('S01: login works, and a wrong password or unknown email give the SAME error', async () => {
  await signUp('login@test.example');
  const good = await call('POST', '/api/auth/login', { body: { email: 'login@test.example', password: 'password123' } });
  assert.equal(good.status, 200);
  assert.equal(typeof good.body.token, 'string');

  const wrongPassword = await call('POST', '/api/auth/login', { body: { email: 'login@test.example', password: 'nope-nope-nope' } });
  const unknownEmail = await call('POST', '/api/auth/login', { body: { email: 'ghost@test.example', password: 'nope-nope-nope' } });
  assert.equal(wrongPassword.status, 401);
  assert.equal(wrongPassword.body.error.code, 'INVALID_CREDENTIALS');
  assert.deepEqual(unknownEmail.body, wrongPassword.body);
});

test('S01: GET /api/auth/me returns the logged-in user', async () => {
  const { token } = await signUp('me@test.example', 'organizer');
  const res = await call('GET', '/api/auth/me', { token });
  assert.equal(res.status, 200);
  assert.equal(res.body.user.email, 'me@test.example');
  assert.equal(res.body.user.role, 'organizer');
});

test('S01: missing, edited, garbage and expired tokens are UNAUTHENTICATED', async () => {
  const { token, user } = await signUp('tok@test.example');
  const [header, , signature] = token.split('.');
  const forgedPayload = Buffer.from(JSON.stringify({ sub: user.id, role: 'organizer', exp: 9999999999 })).toString('base64url');
  const expired = signToken({ sub: user.id, role: 'attendee' }, SECRET, { now: Date.now() - 2 * 60 * 60 * 1000 });
  const noneAlg = `${Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url')}.${token.split('.')[1]}.`;

  for (const bad of [undefined, 'garbage', `${header}.${forgedPayload}.${signature}`, expired, noneAlg]) {
    const res = await call('GET', '/api/auth/me', { token: bad });
    assert.equal(res.status, 401, `token ${String(bad).slice(0, 20)}`);
    assert.equal(res.body.error.code, 'UNAUTHENTICATED');
  }
});

test('S13: an attendee cannot create an event (FORBIDDEN)', async () => {
  const { token } = await signUp('att-create@test.example');
  const res = await call('POST', '/api/events', {
    token, body: { title: 'X', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' },
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'FORBIDDEN');
});

test('S13: organizer B cannot add tiers to or publish organizer A\'s event', async () => {
  const a = await signUp('org-a@test.example', 'organizer');
  const b = await signUp('org-b@test.example', 'organizer');
  const event = (await call('POST', '/api/events', {
    token: a.token, body: { title: 'A only', city: 'Lagos', startsAt: '2026-12-05T17:00:00Z' },
  })).body;

  const tier = await call('POST', `/api/events/${event.id}/tiers`, {
    token: b.token, body: { name: 'VIP', priceCents: 100, capacity: 5 },
  });
  assert.equal(tier.status, 403);
  assert.equal(tier.body.error.code, 'FORBIDDEN');
  const publish = await call('POST', `/api/events/${event.id}/publish`, { token: b.token });
  assert.equal(publish.body.error.code, 'FORBIDDEN');

  // B cannot see A's draft, and the draft is not on A's public list either.
  assert.equal((await call('GET', `/api/events/${event.id}`, { token: b.token })).status, 404);
  assert.equal((await call('GET', `/api/events/${event.id}`, { token: a.token })).status, 200);
  const mine = await call('GET', '/api/my/events', { token: b.token });
  assert.deepEqual(mine.body.events, []);
});

test('S13: attendee B cannot read, pay or cancel attendee A\'s booking (FORBIDDEN)', async () => {
  const org = await signUp('org-c@test.example', 'organizer');
  const a = await signUp('att-a@test.example');
  const b = await signUp('att-b@test.example');
  const { event, tier } = await liveEvent(org.token);

  const booking = (await call('POST', '/api/bookings', {
    token: a.token, body: { eventId: event.id, tierId: tier.id, quantity: 1 },
  })).body;
  assert.equal(booking.userId, a.user.id); // the owner comes from the token

  for (const [method, path] of [
    ['GET', `/api/bookings/${booking.reference}`],
    ['POST', `/api/bookings/${booking.reference}/pay`],
    ['POST', `/api/bookings/${booking.reference}/cancel`],
  ]) {
    const res = await call(method, path, { token: b.token });
    assert.equal(res.status, 403, `${method} ${path}`);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  }
  assert.equal((await call('GET', `/api/bookings/${booking.reference}`, { token: a.token })).status, 200);
});

test('S13: the bookings list holds only your own bookings', async () => {
  const org = await signUp('org-d@test.example', 'organizer');
  const a = await signUp('att-a2@test.example');
  const b = await signUp('att-b2@test.example');
  const { event, tier } = await liveEvent(org.token);
  const make = (token) => call('POST', '/api/bookings', { token, body: { eventId: event.id, tierId: tier.id, quantity: 1 } });
  await make(a.token);
  await make(a.token);
  await make(b.token);

  const listA = (await call('GET', '/api/bookings', { token: a.token })).body.bookings;
  const listB = (await call('GET', '/api/bookings', { token: b.token })).body.bookings;
  assert.equal(listA.length, 2);
  assert.equal(listB.length, 1);
  assert.ok(listA.every((x) => x.userId === a.user.id));
  assert.equal((await call('GET', '/api/bookings')).status, 401);
});
