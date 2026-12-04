// Passwords are never stored. We store a one-way "fingerprint" made with scrypt.
// Stored format:  scrypt$<salt>$<hash>   (salt and hash are hex text)

import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { DomainError } from '../domain/errors.js';

const scryptAsync = promisify(scrypt);
const SALT_BYTES = 16; // a fresh random salt for every password
const KEY_BYTES = 64; // length of the fingerprint

function requirePasswordText(password) {
  if (typeof password !== 'string' || password === '') {
    throw new DomainError('Password is required', 'VALIDATION');
  }
}

export async function hashPassword(password) {
  requirePasswordText(password);
  const salt = randomBytes(SALT_BYTES);
  const key = await scryptAsync(password, salt, KEY_BYTES);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;

  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;

  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  if (salt.length === 0 || expected.length === 0) return false;

  const actual = await scryptAsync(password, salt, expected.length);
  // Constant-time compare: it takes the same time whether the guess is close or far.
  return timingSafeEqual(actual, expected);
}
