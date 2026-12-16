// Opens the SQLite database and makes sure the tables exist.
// node:sqlite is built into Node, so there is nothing to install.
// It works one step at a time (synchronously): each call finishes before the next starts.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// data/ is in .gitignore, so the database file is never committed.
export const DEFAULT_DB_FILE = path.join(projectRoot, 'data', 'ticketing.db');

const schema = fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

 function ensureBookingColumns(db) {
  const table = db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'bookings'",
  ).get();
  if (table === undefined) return;

  const columns = new Set(
    db.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name),
  );
  if (!columns.has('checked_in_at')) {
    db.exec('ALTER TABLE bookings ADD COLUMN checked_in_at TEXT');
  }
  if (!columns.has('created_at')) {
    db.exec("ALTER TABLE bookings ADD COLUMN created_at TEXT NOT NULL DEFAULT ''");
  }
  if (!columns.has('refund_cents')) {
    db.exec('ALTER TABLE bookings ADD COLUMN refund_cents INTEGER NOT NULL DEFAULT 0');
  }
  if (!columns.has('cancel_reason')) {
    db.exec('ALTER TABLE bookings ADD COLUMN cancel_reason TEXT');
  }
}

// Pass ':memory:' to get a throw-away database that disappears when the program ends.
export function openDatabase(file = DEFAULT_DB_FILE) {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(schema);
  ensureBookingColumns(db);
  return db;
}
