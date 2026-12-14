import test from 'node:test';
import assert from 'node:assert/strict';
import { SECURITY_HEADERS, setSecurityHeaders } from '../src/http/securityHeaders.js';

test('security headers: the policy allows scripts only from our own files', () => {
  const csp = SECURITY_HEADERS['Content-Security-Policy'];
  const scriptRule = csp.split('; ').find((rule) => rule.startsWith('script-src'));
  assert.equal(scriptRule, "script-src 'self'"); // no 'unsafe-inline', no outside hosts
  assert.ok(csp.includes("object-src 'none'"));
  assert.ok(csp.includes("frame-ancestors 'none'"));
});

test('security headers: nosniff and a referrer policy are present', () => {
  assert.equal(SECURITY_HEADERS['X-Content-Type-Options'], 'nosniff');
  assert.equal(SECURITY_HEADERS['Referrer-Policy'], 'no-referrer');
});

test('security headers: setSecurityHeaders puts every header on the response', () => {
  const set = {};
  setSecurityHeaders({ setHeader: (name, value) => { set[name] = value; } });
  assert.deepEqual(set, { ...SECURITY_HEADERS });
});

test('security headers: the list cannot be changed from outside', () => {
  assert.throws(() => { 'use strict'; SECURITY_HEADERS['X-Content-Type-Options'] = 'no'; }, TypeError);
});
