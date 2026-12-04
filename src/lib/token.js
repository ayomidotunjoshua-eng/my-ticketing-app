// Signed login tokens (HS256, the "JWT" format) using only node:crypto.
// A token is three base64url parts:  header.payload.signature
// The secret is passed in by the caller. It is never written in this file.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

const DEFAULT_LIFETIME_SECONDS = 60 * 60; // 1 hour

function fail(message = 'Login required') {
  return new DomainError(message, 'UNAUTHENTICATED');
}

function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length < 16) {
    throw new Error('Token secret is missing or too short (use at least 16 characters)');
  }
}

function encode(object) {
  return Buffer.from(JSON.stringify(object)).toString('base64url');
}

function sign(data, secret) {
  return createHmac('sha256', secret).update(data).digest();
}

export function signToken({ sub, role }, secret, { expiresInSeconds = DEFAULT_LIFETIME_SECONDS, now = Date.now() } = {}) {
  requireSecret(secret);
  const issuedAt = Math.floor(now / 1000);
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({ sub, role, iat: issuedAt, exp: issuedAt + expiresInSeconds });
  const signature = sign(`${header}.${payload}`, secret).toString('base64url');
  return `${header}.${payload}.${signature}`;
}

export function verifyToken(token, secret, { now = Date.now() } = {}) {
  requireSecret(secret);
  if (typeof token !== 'string') throw fail();

  const parts = token.split('.');
  if (parts.length !== 3) throw fail();
  const [headerPart, payloadPart, signaturePart] = parts;

  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
  } catch {
    throw fail();
  }

  // Only HS256 is allowed. This blocks the "alg: none" trick.
  if (!header || header.alg !== 'HS256') throw fail();

  const expected = sign(`${headerPart}.${payloadPart}`, secret);
  const given = Buffer.from(signaturePart, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw fail();

  if (!payload || typeof payload.exp !== 'number' || Math.floor(now / 1000) >= payload.exp) {
    throw fail('Your session has expired. Please log in again.');
  }
  return payload;
}
