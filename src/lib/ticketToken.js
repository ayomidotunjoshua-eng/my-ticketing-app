// Signed ticket codes for the QR code (Build 9).
// A code looks like  <payload>.<signature>  where the payload is only the booking
// reference and the time it was issued. No name, no email: if someone photographs a
// QR code they learn nothing about the person.
// The signature is HMAC-SHA256 made with TICKET_SECRET. That secret is different from the
// login-token secret, so a leak of one does not break the other.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

const MAX_CODE_LENGTH = 400;

function invalid() {
  return new DomainError('This ticket code is not valid', 'INVALID_TICKET');
}

function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length < 16) {
    throw new Error('Ticket secret is missing or too short (use at least 16 characters)');
  }
}

function sign(payload, secret) {
  return createHmac('sha256', secret).update(payload).digest();
}

export function signTicket(reference, secret, { now = Date.now() } = {}) {
  requireSecret(secret);
  if (typeof reference !== 'string' || reference.trim() === '') {
    throw new DomainError('A booking reference is required', 'VALIDATION');
  }
  const payload = Buffer.from(JSON.stringify({ r: reference, i: Math.floor(now / 1000) })).toString('base64url');
  return `${payload}.${sign(payload, secret).toString('base64url')}`;
}

// Returns { reference, issuedAt } or throws INVALID_TICKET.
export function verifyTicket(code, secret) {
  requireSecret(secret);
  if (typeof code !== 'string' || code.length === 0 || code.length > MAX_CODE_LENGTH) throw invalid();

  const parts = code.trim().split('.');
  if (parts.length !== 2) throw invalid();
  const [payload, signature] = parts;

  // Check the signature FIRST, before reading anything inside the payload.
  const expected = sign(payload, secret);
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw invalid();

  let data;
  try {
    data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  if (data === null || typeof data.r !== 'string' || data.r === '' || !Number.isInteger(data.i)) throw invalid();
  return { reference: data.r, issuedAt: new Date(data.i * 1000).toISOString() };
}
