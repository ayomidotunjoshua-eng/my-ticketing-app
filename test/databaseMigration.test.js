import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/db/connection.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ticketing-migration-'));
const dbFile = path.join(dir, 'old.db');

after(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

test('opening an older database adds the Build 8 and Build 9 booking columns', () => {
  const oldDb = new DatabaseSync(dbFile);
  oldDb.exec(`
    CREATE TABLE bookings (
      id TEXT PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      event_id TEXT NOT NULL,
      tier_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      total_cents INTEGER NOT NULL,
      status TEXT NOT NULL
    );
  `);
  oldDb.close();

  const db = openDatabase(dbFile);
  const columns = new Set(
    db.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name),
  );

  assert.equal(columns.has('checked_in_at'), true);
  assert.equal(columns.has('created_at'), true);
  assert.equal(columns.has('refund_cents'), true);
  assert.equal(columns.has('cancel_reason'), true);
  db.close();
});
