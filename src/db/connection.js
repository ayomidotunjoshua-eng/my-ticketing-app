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

// Pass ':memory:' to get a throw-away database that disappears when the program ends.
export function openDatabase(file = DEFAULT_DB_FILE) {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(schema);
  return db;
}
