import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';

test('the port defaults to 3000', () => {
  assert.equal(loadConfig({}).port, 3000);
  assert.equal(loadConfig({ PORT: '' }).port, 3000);
});

test('PORT is read from the environment', () => {
  assert.equal(loadConfig({ PORT: '4100' }).port, 4100);
});

test('a bad PORT stops the server from starting', () => {
  assert.throws(() => loadConfig({ PORT: 'abc' }));
  assert.throws(() => loadConfig({ PORT: '70000' }));
  assert.throws(() => loadConfig({ PORT: '12.5' }));
});
