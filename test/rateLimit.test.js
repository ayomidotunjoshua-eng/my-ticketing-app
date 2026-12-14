import test from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '../src/lib/rateLimit.js';

function clock(start = 0) {
  let time = start;
  return { now: () => time, advance: (ms) => { time += ms; } };
}

test('rate limit: attempts up to the limit are allowed, the next one is not', () => {
  const c = clock();
  const limiter = createRateLimiter({ limit: 3, windowMs: 60_000, now: c.now });
  assert.deepEqual(limiter.check('ip-1'), { allowed: true, remaining: 2 });
  assert.deepEqual(limiter.check('ip-1'), { allowed: true, remaining: 1 });
  assert.deepEqual(limiter.check('ip-1'), { allowed: true, remaining: 0 });
  assert.deepEqual(limiter.check('ip-1'), { allowed: false, retryAfterSeconds: 60 });
});

test('rate limit: each key has its own count', () => {
  const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, now: clock().now });
  assert.equal(limiter.check('ip-1').allowed, true);
  assert.equal(limiter.check('ip-1').allowed, false);
  assert.equal(limiter.check('ip-2').allowed, true);
});

test('rate limit: the count starts again when the window ends (exact boundary included)', () => {
  const c = clock();
  const limiter = createRateLimiter({ limit: 1, windowMs: 1000, now: c.now });
  assert.equal(limiter.check('ip').allowed, true);
  c.advance(999);
  assert.deepEqual(limiter.check('ip'), { allowed: false, retryAfterSeconds: 1 });
  c.advance(1);
  assert.equal(limiter.check('ip').allowed, true);
});

test('rate limit: assertAllowed throws RATE_LIMITED with the wait time', () => {
  const limiter = createRateLimiter({ limit: 1, windowMs: 30_000, now: clock().now });
  limiter.assertAllowed('ip');
  assert.throws(() => limiter.assertAllowed('ip'), (error) => error.code === 'RATE_LIMITED' && /30 seconds/.test(error.message));
});

test('rate limit: reset clears everything, and bad settings are refused', () => {
  const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, now: clock().now });
  limiter.check('ip');
  limiter.reset();
  assert.equal(limiter.check('ip').allowed, true);
  assert.throws(() => createRateLimiter({ limit: 0 }), TypeError);
  assert.throws(() => createRateLimiter({ windowMs: 1.5 }), TypeError);
});
