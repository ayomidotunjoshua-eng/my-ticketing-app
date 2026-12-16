import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DomainError } from '../domain/errors.js';
import { Router } from './router.js';

// ONE place that turns a DomainError code into an HTTP status.
const STATUS_BY_CODE = {
  VALIDATION: 400,
  INVALID_JSON: 400,
  BAD_REQUEST: 400,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  CONFLICT: 409,
  SOLD_OUT: 409,
  INVALID_STATE: 409,
  INVALID_TRANSITION: 409,
  PAYMENT_DECLINED: 402,
  FORBIDDEN: 403,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  EMAIL_TAKEN: 409,
  INVALID_TICKET: 400,
  DUPLICATE_SCAN: 409,
  RATE_LIMITED: 429,
  EVENT_STARTED: 409,
  BOOKING_EXPIRED: 409,
  NOT_SOLD_OUT: 409,
  ALREADY_ON_WAITLIST: 409,
  OFFER_EXPIRED: 409,
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const MAX_BODY_BYTES = 1_000_000;

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
  });
  res.end(text);
}

// Every error leaves the server in this one shape: {"error":{"code","message"}}.
function sendError(res, status, code, message) {
  sendJson(res, status, { error: { code, message } });
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new DomainError('The request body is too large', 'BAD_REQUEST');
    }
    chunks.push(chunk);
  }
  if (size === 0) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new DomainError('The request body is not valid JSON', 'INVALID_JSON');
  }
}

// Finds a file inside publicDir. Returns null for anything that would leave that folder.
function resolveStaticPath(publicDir, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const root = path.resolve(publicDir);
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const full = path.resolve(root, relative);
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  return full;
}

async function serveStatic(publicDir, req, res, urlPath) {
  const full = resolveStaticPath(publicDir, urlPath);
  if (full === null) return false;
  let data;
  try {
    data = await fs.readFile(full);
  } catch {
    return false; // missing file, or a folder
  }
  const type = MIME_TYPES[path.extname(full).toLowerCase()] ?? 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length });
  res.end(req.method === 'HEAD' ? undefined : data);
  return true;
}

// Build 3: a server with /health and static files. Real routes arrive in Build 4.
export function createApp({ publicDir, router = new Router(), logger = console } = {}) {
  if (typeof publicDir !== 'string') throw new TypeError('createApp needs a publicDir');

  router.get('/health', async () => ({ status: 200, body: { status: 'ok' } }));

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
    const isHealth = url.pathname === '/health';

    if (isApi || isHealth) {
      const found = router.match(req.method, url.pathname);
      if (found === null) {
        return sendError(res, 404, 'NOT_FOUND', `No route for ${req.method} ${url.pathname}`);
      }
      if (found.methodNotAllowed) {
        return sendError(res, 405, 'METHOD_NOT_ALLOWED', `${req.method} is not allowed here`);
      }
      const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readJsonBody(req) : undefined;
      const result = await found.handler({
        params: found.params,
        headers: req.headers,
        query: Object.fromEntries(url.searchParams),
        body,
        ip: req.socket.remoteAddress,
      });
      return sendJson(res, result.status ?? 200, result.body);
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && await serveStatic(publicDir, req, res, url.pathname)) {
      return undefined;
    }
    return sendError(res, 404, 'NOT_FOUND', `Nothing found at ${url.pathname}`);
  }

  return http.createServer(async (req, res) => {
    try {
      await handle(req, res);
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (error instanceof DomainError) {
        sendError(res, STATUS_BY_CODE[error.code] ?? 400, error.code, error.message);
        return;
      }
      // Unknown failure: the full error goes to the server log ONLY. The client gets a plain message.
      logger.error(error);
      sendError(res, 500, 'INTERNAL', 'Something went wrong on the server');
    }
  });
}
