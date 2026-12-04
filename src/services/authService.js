// The kitchen for accounts: sign up, log in, and check a token.
// Gets plain values in. Returns plain values, or throws a DomainError.
// It never sees a request or a status code.

import { DomainError } from '../domain/errors.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signToken, verifyToken } from '../lib/token.js';

export const ROLES = ['attendee', 'organizer', 'staff'];
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 200; // stops someone sending a huge password to slow the server

function asRecord(body) {
  return body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {};
}

function readEmail(value) {
  if (typeof value !== 'string') throw new DomainError('Email is required', 'VALIDATION');
  const email = value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new DomainError('Email is not valid', 'VALIDATION');
  }
  return email;
}

function readPassword(value) {
  if (typeof value !== 'string' || value.length < MIN_PASSWORD_LENGTH) {
    throw new DomainError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`, 'VALIDATION');
  }
  if (value.length > MAX_PASSWORD_LENGTH) {
    throw new DomainError('Password is too long', 'VALIDATION');
  }
  return value;
}

// Never includes the password hash.
function publicUser(user) {
  return { id: user.id, email: user.email, role: user.role };
}

export function createAuthService({ repos, tokenSecret, now = () => Date.now() }) {
  const wrongLogin = () => new DomainError('Wrong email or password', 'INVALID_CREDENTIALS');
  // Used when the email is unknown, so "no such user" takes as long as "wrong password".
  const dummyHash = hashPassword('not-a-real-password');

  function issue(user) {
    return signToken({ sub: user.id, role: user.role }, tokenSecret, { now: now() });
  }

  return {
    async signup(body) {
      const { email, password, role = 'attendee' } = asRecord(body);
      const cleanEmail = readEmail(email);
      readPassword(password);
      if (!ROLES.includes(role)) {
        throw new DomainError(`role must be one of: ${ROLES.join(', ')}`, 'VALIDATION');
      }
      if (await repos.findUserByEmail(cleanEmail) !== null) {
        throw new DomainError('That email is already registered', 'EMAIL_TAKEN');
      }
      const user = await repos.createUser({
        email: cleanEmail,
        passwordHash: await hashPassword(password),
        role,
      });
      return { token: issue(user), user: publicUser(user) };
    },

    async login(body) {
      const { email, password } = asRecord(body);
      if (typeof email !== 'string' || typeof password !== 'string') throw wrongLogin();
      const user = await repos.findUserByEmail(email.trim().toLowerCase());
      const ok = await verifyPassword(password, user === null ? await dummyHash : user.passwordHash);
      if (user === null || !ok) throw wrongLogin();
      return { token: issue(user), user: publicUser(user) };
    },

    // Turns a token into the current user, or throws UNAUTHENTICATED.
    async authenticate(token) {
      const payload = verifyToken(token, tokenSecret, { now: now() });
      const user = await repos.findUserById(payload.sub);
      if (user === null) throw new DomainError('Login required', 'UNAUTHENTICATED');
      return publicUser(user);
    },
  };
}
