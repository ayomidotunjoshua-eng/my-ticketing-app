import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/http/app.js';
import { Router } from '../src/http/router.js';
import { DomainError } from '../src/domain/errors.js';

let server;
let base;
let publicDir;
let secretFile;
const quietLogger = { error() {} };

before(async () => {
  // A throwaway folder: one page inside public/, one secret file next to it.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capstone-'));
  publicDir = path.join(root, 'public');
  fs.mkdirSync(publicDir);
  fs.writeFileSync(path.join(publicDir, 'index.html'), '<h1>hello</h1>');
  fs.writeFileSync(path.join(publicDir, 'app.js'), 'console.log(1)');
  secretFile = path.join(root, 'secret.txt');
  fs.writeFileSync(secretFile, 'TOP SECRET');

  const router = new Router();
  router.post('/api/echo', async ({ body }) => ({ status: 201, body: { got: body } }));
  router.get('/api/domain-error', async () => { throw new DomainError('Not enough tickets remain', 'SOLD_OUT'); });
  router.get('/api/crash', async () => { throw new Error('secret database password is hunter2'); });

  server = createApp({ publicDir, router, logger: quietLogger });
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

// Raw request, so that "../" is not tidied up before it is sent.
function rawGet(rawPath) {
  return new Promise((resolve, reject) => {
    import('node:http').then(({ default: http }) => {
      http.get({ host: 'localhost', port: server.address().port, path: rawPath }, (res) => {
        let text = '';
        res.on('data', (c) => { text += c; });
        res.on('end', () => resolve({ status: res.statusCode, text }));
      }).on('error', reject);
    });
  });
}

test('GET /health returns {"status":"ok"}', async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/json/);
  assert.deepEqual(await res.json(), { status: 'ok' });
});

test('an unknown /api path is a JSON 404 in the standard shape', async () => {
  const res = await fetch(`${base}/api/nothing-here`);
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.error.code, 'NOT_FOUND');
  assert.equal(typeof body.error.message, 'string');
});

test('bad JSON is a JSON 400', async () => {
  const res = await fetch(`${base}/api/echo`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{ not json',
  });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, 'INVALID_JSON');
});

test('good JSON reaches the handler', async () => {
  const res = await fetch(`${base}/api/echo`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ a: 1 }),
  });
  assert.equal(res.status, 201);
  assert.deepEqual(await res.json(), { got: { a: 1 } });
});

test('a DomainError becomes its status with the same error shape', async () => {
  const res = await fetch(`${base}/api/domain-error`);
  assert.equal(res.status, 409);
  assert.deepEqual(await res.json(), { error: { code: 'SOLD_OUT', message: 'Not enough tickets remain' } });
});

test('an unexpected crash is a 500 and never shows the message or a stack trace', async () => {
  const res = await fetch(`${base}/api/crash`);
  const text = await res.text();
  assert.equal(res.status, 500);
  assert.equal(JSON.parse(text).error.code, 'INTERNAL');
  assert.ok(!text.includes('hunter2'));
  assert.ok(!text.includes('at '), 'no stack trace lines');
});

test('wrong method on a real path is a JSON 405', async () => {
  const res = await fetch(`${base}/health`, { method: 'POST' });
  assert.equal(res.status, 405);
  assert.equal((await res.json()).error.code, 'METHOD_NOT_ALLOWED');
});

test('static: / serves index.html and files get the right type', async () => {
  const home = await fetch(`${base}/`);
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /text\/html/);
  assert.equal(await home.text(), '<h1>hello</h1>');
  const js = await fetch(`${base}/app.js`);
  assert.match(js.headers.get('content-type'), /text\/javascript/);
});

test('static: a missing file is a JSON 404', async () => {
  const res = await fetch(`${base}/missing.html`);
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error.code, 'NOT_FOUND');
});

test('static: a path cannot escape the public folder', async () => {
  for (const attack of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/%2e%2e%5csecret.txt', '/a%00.html']) {
    const res = await rawGet(attack);
    assert.notEqual(res.status, 200, attack);
    assert.ok(!res.text.includes('TOP SECRET'), attack);
  }
});

test('static: createApp needs a publicDir', () => {
  assert.throws(() => createApp({}), TypeError);
});
