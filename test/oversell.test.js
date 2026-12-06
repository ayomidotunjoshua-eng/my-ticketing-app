import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { DomainError } from '../src/domain/errors.js';

// S08: the last seat is sold to only one person.
// If the atomic UPDATE in src/repositories/sqlite.js is removed, this test FAILS.

test('S08: 50 people book the last seat at the same moment, and exactly 1 gets it', async () => {
  const BUYERS = 50;
  const db = openDatabase(':memory:');
  try {
    const repos = createSqliteRepository(db);
    const eventService = createEventService({ repos });
    const bookingService = createBookingService({ repos });

    const event = await eventService.createEvent('organizer-1', {
      title: 'Last Seat Party',
      city: 'Lagos',
      venue: 'Yaba Hub',
      startsAt: '2026-12-05T17:00:00Z',
    });
    const tier = await eventService.addTier('organizer-1', event.id, { name: 'General', priceCents: 500_000, capacity: 1 });
    await eventService.publishEvent('organizer-1', event.id);

    const outcomes = await Promise.all(
      Array.from({ length: BUYERS }, (_, i) =>
        bookingService
          .book(`buyer-${i + 1}`, { eventId: event.id, tierId: tier.id, quantity: 1 })
          .then(() => 'BOOKED', (error) => (error instanceof DomainError ? error.code : `ERROR: ${error.message}`)),
      ),
    );

    assert.equal(outcomes.filter((outcome) => outcome === 'BOOKED').length, 1);
    assert.equal(outcomes.filter((outcome) => outcome === 'SOLD_OUT').length, BUYERS - 1);

    const seatsInBookings = db
      .prepare('SELECT COALESCE(SUM(quantity), 0) AS seats FROM bookings WHERE tier_id = ?')
      .get(tier.id).seats;
    const soldColumn = db.prepare('SELECT sold FROM ticket_tiers WHERE id = ?').get(tier.id).sold;
    assert.equal(seatsInBookings, 1, 'only 1 seat may be held by bookings');
    assert.equal(soldColumn, 1, 'sold must never pass capacity');
  } finally {
    db.close();
  }
});
