import test from 'node:test';
import assert from 'node:assert/strict';
import { signTicket, verifyTicket } from '../src/lib/ticketToken.js';

const SECRET = 'a-ticket-secret-1234567890';

test('ticket: sign then verify gives back the reference and the time', () => {
  const now = Date.parse('2026-12-05T10:00:00Z');
  const code = signTicket('ABCD2345', SECRET, { now });
  assert.deepEqual(verifyTicket(code, SECRET), { reference: 'ABCD2345', issuedAt: '2026-12-05T10:00:00.000Z' });
});

test('ticket: the code holds only the reference and a time, never a name or email', () => {
  const code = signTicket('ABCD2345', SECRET);
  const payload = JSON.parse(Buffer.from(code.split('.')[0], 'base64url').toString('utf8'));
  assert.deepEqual(Object.keys(payload).sort(), ['i', 'r']);
});

test('ticket: an edited payload is INVALID_TICKET', () => {
  const [, signature] = signTicket('ABCD2345', SECRET).split('.');
  const forged = Buffer.from(JSON.stringify({ r: 'ZZZZ9999', i: 1 })).toString('base64url');
  assert.throws(() => verifyTicket(`${forged}.${signature}`, SECRET), { code: 'INVALID_TICKET' });
});

test('ticket: a code signed with another secret is INVALID_TICKET', () => {
  const code = signTicket('ABCD2345', 'another-secret-1234567890');
  assert.throws(() => verifyTicket(code, SECRET), { code: 'INVALID_TICKET' });
});

test('ticket: made-up, empty, wrong-type and oversized codes are INVALID_TICKET', () => {
  for (const bad of ['', 'abc', 'a.b.c', 'a.b', '.', undefined, null, 42, {}, 'x'.repeat(401)]) {
    assert.throws(() => verifyTicket(bad, SECRET), { code: 'INVALID_TICKET' }, String(bad).slice(0, 20));
  }
});

test('ticket: a login token is not a valid ticket (different secret, different shape)', () => {
  assert.throws(() => verifyTicket('aaa.bbb.ccc', SECRET), { code: 'INVALID_TICKET' });
});

test('ticket: a missing or short secret is refused, with no default', () => {
  assert.throws(() => signTicket('ABCD2345', undefined), /secret/i);
  assert.throws(() => signTicket('ABCD2345', 'short'), /secret/i);
  assert.throws(() => verifyTicket('a.b', ''), /secret/i);
});

test('ticket: a missing reference is VALIDATION', () => {
  assert.throws(() => signTicket('', SECRET), { code: 'VALIDATION' });
});
