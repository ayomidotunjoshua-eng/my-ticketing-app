import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../public/js/session.js';

// The browser helpers that do not need a browser: we give them a fake storage.
function fakeStorage() {
  const data = new Map();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
}

const user = { id: 'u1', email: 'ada@test.example', role: 'attendee' };

test('session: nothing saved means not logged in, and no auth header', () => {
  const session = createSession(fakeStorage());
  assert.equal(session.isLoggedIn(), false);
  assert.equal(session.token(), null);
  assert.deepEqual(session.authHeader(), {});
});

test('session: save, read, build the Bearer header, then clear', () => {
  const session = createSession(fakeStorage());
  session.save({ token: 'abc.def.ghi', user });
  assert.equal(session.isLoggedIn(), true);
  assert.deepEqual(session.user(), user);
  assert.deepEqual(session.authHeader(), { Authorization: 'Bearer abc.def.ghi' });
  session.clear();
  assert.equal(session.isLoggedIn(), false);
});

test('session: damaged saved data counts as logged out, and blocked storage does not crash', () => {
  const broken = fakeStorage();
  broken.setItem('ticketing.session', '{not json');
  assert.equal(createSession(broken).isLoggedIn(), false);

  const blocked = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
    removeItem() { throw new Error('blocked'); },
  };
  const session = createSession(blocked);
  assert.doesNotThrow(() => session.save({ token: 't', user }));
  assert.equal(session.isLoggedIn(), false);
  assert.doesNotThrow(() => session.clear());
});

test('session: works with no storage at all', () => {
  const session = createSession(null);
  session.save({ token: 't', user });
  assert.equal(session.isLoggedIn(), false);
});
