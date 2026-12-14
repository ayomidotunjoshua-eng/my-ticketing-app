import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readPort(value) {
  if (value === undefined || value === '') return 3000;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be a whole number from 0 to 65535, got "${value}"`);
  }
  return port;
}

// The port comes from the PORT environment variable. The default is 3000.
export function loadConfig(env = process.env) {
  return {
    port: readPort(env.PORT),
    // No default on purpose: server.js refuses to start without it.
    tokenSecret: env.TOKEN_SECRET,
    // No default either: a forged ticket code must never be acceptable by accident.
    ticketSecret: env.TICKET_SECRET,
    publicDir: path.join(projectRoot, 'public'),
  };
}
