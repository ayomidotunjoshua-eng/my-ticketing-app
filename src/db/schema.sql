-- The database tables. Safe to run many times: every table is created only if it is missing.
-- Money is always whole cents (INTEGER). Times are UTC text (ISO strings).

-- Build 7: real users. The password is never stored, only its scrypt hash.
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('attendee', 'organizer', 'staff')),
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id           TEXT PRIMARY KEY,
  organizer_id TEXT,
  title        TEXT NOT NULL CHECK (length(trim(title)) > 0),
  city         TEXT NOT NULL CHECK (length(trim(city)) > 0),
  venue        TEXT NOT NULL DEFAULT '',
  starts_at    TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published'))
);

CREATE TABLE IF NOT EXISTS ticket_tiers (
  id          TEXT PRIMARY KEY,
  event_id    TEXT NOT NULL REFERENCES events (id),
  name        TEXT NOT NULL CHECK (length(trim(name)) > 0),
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  capacity    INTEGER NOT NULL CHECK (capacity >= 1),
  sold        INTEGER NOT NULL DEFAULT 0,
  CHECK (sold >= 0 AND sold <= capacity),
  UNIQUE (event_id, name COLLATE NOCASE)
);

CREATE TABLE IF NOT EXISTS bookings (
  id            TEXT PRIMARY KEY,
  reference     TEXT NOT NULL UNIQUE,
  event_id      TEXT NOT NULL REFERENCES events (id),
  tier_id       TEXT NOT NULL REFERENCES ticket_tiers (id),
  user_id       TEXT NOT NULL CHECK (length(trim(user_id)) > 0),
  quantity      INTEGER NOT NULL CHECK (quantity >= 1),
  total_cents   INTEGER NOT NULL CHECK (total_cents >= 0),
  status        TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'cancelled', 'refunded', 'checked_in')),
  checked_in_at TEXT,
  -- Build 8: when it was made (for the hold time), what was paid back, and why it was cancelled.
  created_at    TEXT NOT NULL,
  refund_cents  INTEGER NOT NULL DEFAULT 0 CHECK (refund_cents >= 0),
  cancel_reason TEXT
);

-- Build 8: the waitlist. One line for each tier, in the order of rowid.
-- offered_until is set while a seat is held for the person.
CREATE TABLE IF NOT EXISTS waitlist_entries (
  id            TEXT PRIMARY KEY,
  event_id      TEXT NOT NULL REFERENCES events (id),
  tier_id       TEXT NOT NULL REFERENCES ticket_tiers (id),
  user_id       TEXT NOT NULL CHECK (length(trim(user_id)) > 0),
  quantity      INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  status        TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'offered', 'accepted', 'expired')),
  offered_until TEXT,
  created_at    TEXT NOT NULL
);
