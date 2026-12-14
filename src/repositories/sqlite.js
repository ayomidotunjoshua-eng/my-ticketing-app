// The store room, now backed by SQLite. It has the same methods as memory.js,
// so the services do not change.
//
// Rules: every query uses placeholders (?). SQL is never built by joining strings.
// The checks (empty title, quantity 1 to 10, enough seats...) come from src/domain/rules.js,
// the same ones inventory.js uses.
//
// BUILD 5, PROMPT 2: overselling is stopped in the DATABASE, not in JavaScript.
// createBooking reserves seats with ONE statement that checks and changes in the same step.

import { DomainError } from '../domain/errors.js';
import { newId, newReference } from '../domain/ids.js';
import {
  MAX_BOOKING_QUANTITY,
  requireRecord,
  requireText,
  requirePositiveInteger,
  requireNonNegativeCents,
  parseStartsAt,
} from '../domain/rules.js';

function tierFromRow(row) {
  return {
    id: row.id,
    name: row.name,
    priceCents: row.price_cents,
    capacity: row.capacity,
    sold: row.sold,
  };
}

function bookingFromRow(row) {
  return {
    id: row.id,
    reference: row.reference,
    eventId: row.event_id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    totalCents: row.total_cents,
    status: row.status,
    checkedInAt: row.checked_in_at ?? null,
  };
}

function userFromRow(row) {
  return { id: row.id, email: row.email, passwordHash: row.password_hash, role: row.role };
}

// Waits for one turn of the event loop, so other requests can run in the gap.
function waitForOtherWork() {
  return new Promise((resolve) => setImmediate(resolve));
}

export function createSqliteRepository(db) {
  const q = {
    insertEvent: db.prepare(
      'INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ),
    eventById: db.prepare('SELECT * FROM events WHERE id = ?'),
    setEventStatus: db.prepare('UPDATE events SET status = ? WHERE id = ?'),
    insertTier: db.prepare(
      'INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    tiersOfEvent: db.prepare('SELECT * FROM ticket_tiers WHERE event_id = ? ORDER BY rowid'),
    tierOfEvent: db.prepare('SELECT * FROM ticket_tiers WHERE id = ? AND event_id = ?'),
    tierById: db.prepare('SELECT * FROM ticket_tiers WHERE id = ?'),
    // The fix: check the seats AND add the booking in ONE statement. If no row changes,
    // there were not enough seats left.
    reserveSeats: db.prepare(
      'UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity',
    ),
    releaseSeats: db.prepare('UPDATE ticket_tiers SET sold = sold - ? WHERE id = ?'),
    summaries: db.prepare(
      `SELECT e.id, e.title, e.city, e.venue, e.starts_at, e.status,
              COUNT(t.id) AS tier_count,
              MIN(t.price_cents) AS min_price_cents,
              COALESCE(SUM(t.capacity - t.sold), 0) AS seats_left
         FROM events e
         LEFT JOIN ticket_tiers t ON t.event_id = e.id
        WHERE ? = 0 OR e.status = 'published'
        GROUP BY e.id
        ORDER BY e.rowid`,
    ),
    insertBooking: db.prepare(
      `INSERT INTO bookings (id, reference, event_id, tier_id, user_id, quantity, total_cents, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    bookingByReference: db.prepare('SELECT * FROM bookings WHERE reference = ?'),
    bookingsOfUser: db.prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY rowid'),
    eventsOfOrganizer: db.prepare('SELECT * FROM events WHERE organizer_id = ? ORDER BY rowid'),
    setBookingStatus: db.prepare('UPDATE bookings SET status = ? WHERE reference = ?'),
    // One atomic statement: it only takes effect if the booking is still 'paid'.
    // The number of changed rows tells us whether THIS call won the check-in.
    checkInBooking: db.prepare(
      "UPDATE bookings SET status = 'checked_in', checked_in_at = ? WHERE reference = ? AND status = 'paid'",
    ),
    insertUser: db.prepare(
      'INSERT INTO users (id, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
    ),
    userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
  };

  function requireEventRow(eventId) {
    requireText(eventId, 'eventId');
    const row = q.eventById.get(eventId);
    if (row === undefined) {
      throw new DomainError(`Event not found: ${eventId}`, 'NOT_FOUND');
    }
    return row;
  }

  // Same shape the memory repository returns: the tiers are a Map.
  function buildEvent(row) {
    const tiers = new Map();
    for (const tierRow of q.tiersOfEvent.all(row.id)) {
      tiers.set(tierRow.id, tierFromRow(tierRow));
    }
    return {
      id: row.id,
      organizerId: row.organizer_id,
      title: row.title,
      city: row.city,
      venue: row.venue,
      startsAt: row.starts_at,
      status: row.status,
      tiers,
    };
  }

  function findBookingRow(reference) {
    return q.bookingByReference.get(requireText(reference, 'reference'));
  }

  return {
    // Users (Build 7). The repository only saves; the rules live in authService.
    async createUser({ email, passwordHash, role }) {
      const id = newId();
      try {
        q.insertUser.run(id, email, passwordHash, role, new Date().toISOString());
      } catch (error) {
        if (String(error.message).includes('UNIQUE')) {
          throw new DomainError('That email is already registered', 'EMAIL_TAKEN');
        }
        throw error;
      }
      return userFromRow(q.userById.get(id));
    },

    // Returns null when there is no such user.
    async findUserByEmail(email) {
      const row = q.userByEmail.get(email);
      return row === undefined ? null : userFromRow(row);
    },

    async findUserById(id) {
      if (typeof id !== 'string') return null;
      const row = q.userById.get(id);
      return row === undefined ? null : userFromRow(row);
    },

    async createEvent(input = {}) {
      requireRecord(input, 'event');
      const { title, city, venue = '', startsAt, organizerId } = input;
      const eventTitle = requireText(title, 'title');
      const eventCity = requireText(city, 'city');
      const startsAtIso = parseStartsAt(startsAt);
      const id = newId();
      q.insertEvent.run(id, organizerId ?? null, eventTitle, eventCity, String(venue).trim(), startsAtIso, 'draft');
      return buildEvent(q.eventById.get(id));
    },

    async addTier(eventId, input = {}) {
      const event = requireEventRow(eventId);
      requireRecord(input, 'tier');
      const { name, priceCents, capacity } = input;
      const tierName = requireText(name, 'name');
      requireNonNegativeCents(priceCents);
      requirePositiveInteger(capacity, 'capacity');

      for (const existing of q.tiersOfEvent.all(event.id)) {
        if (existing.name.toLocaleLowerCase() === tierName.toLocaleLowerCase()) {
          throw new DomainError(`A tier named "${tierName}" already exists`, 'CONFLICT');
        }
      }

      const id = newId();
      q.insertTier.run(id, event.id, tierName, priceCents, capacity, 0);
      return tierFromRow(q.tierById.get(id));
    },

    // Returns null when there is no such event.
    async findEvent(eventId) {
      if (typeof eventId !== 'string') return null;
      const row = q.eventById.get(eventId);
      return row === undefined ? null : buildEvent(row);
    },

    async publishEvent(eventId) {
      const event = requireEventRow(eventId);
      if (event.status === 'published') {
        throw new DomainError('Event is already published', 'INVALID_STATE');
      }
      if (q.tiersOfEvent.all(event.id).length === 0) {
        throw new DomainError('Add at least one ticket tier before publishing', 'INVALID_STATE');
      }
      q.setEventStatus.run('published', event.id);
      return buildEvent(q.eventById.get(event.id));
    },

    async listEventSummaries({ publishedOnly = true } = {}) {
      return q.summaries.all(publishedOnly ? 1 : 0).map((row) => ({
        id: row.id,
        title: row.title,
        city: row.city,
        venue: row.venue,
        startsAt: row.starts_at,
        status: row.status,
        tierCount: row.tier_count,
        minPriceCents: row.min_price_cents,
        seatsLeft: row.seats_left,
      }));
    },

    async createBooking(input = {}) {
      requireRecord(input, 'booking');
      const { eventId, tierId, userId, quantity } = input;
      const event = requireEventRow(eventId);
      requireText(tierId, 'tierId');
      const ownerId = requireText(userId, 'userId');
      requirePositiveInteger(quantity, 'quantity');
      if (quantity > MAX_BOOKING_QUANTITY) {
        throw new DomainError(
          `A booking cannot contain more than ${MAX_BOOKING_QUANTITY} tickets`,
          'VALIDATION',
        );
      }

      // Step 1: look the tier up, because we need its price. We do NOT decide anything
      // from the number of sold seats here: that number can be out of date a moment later.
      const tierRow = q.tierOfEvent.get(tierId, event.id);
      if (tierRow === undefined) {
        throw new DomainError(`Ticket tier not found: ${tierId}`, 'NOT_FOUND');
      }
      const totalCents = tierRow.price_cents * quantity;
      if (!Number.isSafeInteger(totalCents)) {
        throw new DomainError('Booking total exceeds the supported money range', 'VALIDATION');
      }
      const reference = newReference();
      if (q.bookingByReference.get(reference) !== undefined) {
        throw new DomainError('Could not generate a unique booking reference', 'CONFLICT');
      }

      // THE GAP (kept on purpose).
      // SQLite on this computer answers instantly. A database on another server has a
      // real gap: the network. This await stands in for it, so other requests run while we
      // wait. With the fix below the gap is harmless. It is also what makes the
      // overselling test FAIL if the fix is ever removed.
      await waitForOtherWork();

      // Step 2: RESERVE the seats with one atomic statement. The database checks
      // "enough seats left?" and adds the seats in the same step, so two requests can
      // never both take the last seat. No row changed means we lost: SOLD_OUT.
      const { changes } = q.reserveSeats.run(quantity, tierRow.id, quantity);
      if (changes === 0) {
        throw new DomainError('Not enough tickets remain in this tier', 'SOLD_OUT');
      }

      // Step 3: save the booking. If that fails, give the seats back,
      // so a failed booking changes nothing.
      const booking = {
        id: newId(),
        reference,
        eventId: event.id,
        tierId: tierRow.id,
        userId: ownerId,
        quantity,
        totalCents,
        status: 'pending',
      };
      try {
        q.insertBooking.run(
          booking.id, booking.reference, booking.eventId, booking.tierId,
          booking.userId, booking.quantity, booking.totalCents, booking.status,
        );
      } catch (error) {
        q.releaseSeats.run(quantity, tierRow.id);
        throw error;
      }
      return booking;
    },

    async findBookingsByUser(userId) {
      return q.bookingsOfUser.all(String(userId)).map(bookingFromRow);
    },

    async listEventsByOrganizer(organizerId) {
      return q.eventsOfOrganizer.all(String(organizerId)).map(buildEvent);
    },

    // Tries to check a booking in. Returns the booking either way; `changed` says
    // whether THIS call was the one that moved it to checked_in (see checkinService.js).
    async checkIn(reference, now = new Date().toISOString()) {
      const result = q.checkInBooking.run(now, reference);
      const row = q.bookingByReference.get(reference);
      return { changed: result.changes > 0, booking: row === undefined ? null : bookingFromRow(row) };
    },

    // Returns null when there is no such booking.
    async findBooking(reference) {
      const row = findBookingRow(reference);
      return row === undefined ? null : bookingFromRow(row);
    },

    // Cancels a pending booking and gives its seats back.
    async cancelBooking(reference) {
      const bookingReference = requireText(reference, 'reference');
      const row = q.bookingByReference.get(bookingReference);
      if (row === undefined) {
        throw new DomainError(`Booking not found: ${bookingReference}`, 'NOT_FOUND');
      }
      if (row.status !== 'pending') {
        throw new DomainError('Booking has already been cancelled', 'INVALID_STATE');
      }
      const tierRow = q.tierById.get(row.tier_id);
      if (tierRow === undefined || tierRow.sold < row.quantity) {
        throw new DomainError('Booking inventory is inconsistent', 'INVALID_STATE');
      }
      q.releaseSeats.run(row.quantity, row.tier_id);
      q.setBookingStatus.run('cancelled', bookingReference);
      return bookingFromRow(q.bookingByReference.get(bookingReference));
    },

    // Only saves the new status. Whether the move is allowed is decided in the service.
    async setBookingStatus(reference, status) {
      const { changes } = q.setBookingStatus.run(status, reference);
      if (changes === 0) {
        throw new DomainError(`Booking not found: ${reference}`, 'NOT_FOUND');
      }
      return bookingFromRow(q.bookingByReference.get(reference));
    },
  };
}
