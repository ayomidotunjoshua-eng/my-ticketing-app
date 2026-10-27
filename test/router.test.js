import test from 'node:test';
import assert from 'node:assert/strict';
import { Router } from '../src/http/router.js';

const noop = () => {};

test('a static path matches its own method', () => {
  const router = new Router();
  router.get('/health', noop);
  assert.ok(router.match('GET', '/health').handler);
});

test(':params are captured and decoded', () => {
  const router = new Router();
  router.post('/api/events/:id/tiers', noop);
  const found = router.match('POST', '/api/events/abc%20123/tiers');
  assert.deepEqual(found.params, { id: 'abc 123' });
});

test('a trailing slash does not matter', () => {
  const router = new Router();
  router.get('/health', noop);
  assert.ok(router.match('GET', '/health/').handler);
});

test('an unknown path gives null', () => {
  const router = new Router();
  router.get('/health', noop);
  assert.equal(router.match('GET', '/nothing'), null);
});

test('a known path with the wrong method is methodNotAllowed', () => {
  const router = new Router();
  router.get('/health', noop);
  assert.deepEqual(router.match('POST', '/health'), { methodNotAllowed: true });
});

test('a path with a different number of parts does not match', () => {
  const router = new Router();
  router.get('/api/events/:id', noop);
  assert.equal(router.match('GET', '/api/events'), null);
  assert.equal(router.match('GET', '/api/events/1/extra'), null);
});

test('a bad % sequence in a param is BAD_REQUEST', () => {
  const router = new Router();
  router.get('/api/events/:id', noop);
  assert.throws(() => router.match('GET', '/api/events/%E0%A4%A'), (e) => e.code === 'BAD_REQUEST');
});

test('specific routes registered first win over :param routes', () => {
  const router = new Router();
  const specific = () => 'specific';
  const generic = () => 'generic';
  router.get('/api/events/search', specific);
  router.get('/api/events/:id', generic);
  assert.equal(router.match('GET', '/api/events/search').handler, specific);
  assert.equal(router.match('GET', '/api/events/abc').handler, generic);
});
