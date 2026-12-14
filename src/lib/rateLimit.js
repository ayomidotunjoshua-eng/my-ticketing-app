// A small "too many attempts" guard (Build 9), used for login and check-in.
// It counts attempts per key (for example per IP address) inside a time window.
import { DomainError } from '../domain/errors.js';

export function createRateLimiter({ limit = 10, windowMs = 60_000, now = () => Date.now() } = {}) {
  if (!Number.isInteger(limit) || limit < 1) throw new TypeError('limit must be a whole number of at least 1');
  if (!Number.isInteger(windowMs) || windowMs < 1) throw new TypeError('windowMs must be a whole number of at least 1');

  const entries = new Map(); // key -> { count, resetAt }

  function prune(time) {
    for (const [key, entry] of entries) if (time >= entry.resetAt) entries.delete(key);
  }

  return {
    // Counts one attempt. Returns { allowed, remaining } or { allowed: false, retryAfterSeconds }.
    check(key) {
      const time = now();
      if (entries.size > 10_000) prune(time); // never grow without limit
      let entry = entries.get(key);
      if (entry === undefined || time >= entry.resetAt) {
        entry = { count: 0, resetAt: time + windowMs };
        entries.set(key, entry);
      }
      if (entry.count >= limit) {
        return { allowed: false, retryAfterSeconds: Math.ceil((entry.resetAt - time) / 1000) };
      }
      entry.count += 1;
      return { allowed: true, remaining: limit - entry.count };
    },

    // Same as check(), but throws RATE_LIMITED when the limit is passed.
    assertAllowed(key) {
      const result = this.check(key);
      if (!result.allowed) {
        throw new DomainError(`Too many attempts. Try again in ${result.retryAfterSeconds} seconds.`, 'RATE_LIMITED');
      }
    },

    reset() {
      entries.clear();
    },
  };
}
