// Run with: npm run oversell
// 1 seat is left and 50 people press Buy at the same moment (Promise.all).
// Build 5 demo. Before the fix, all 50 people got the seat. With the fix (an atomic
// UPDATE in src/repositories/sqlite.js), exactly 1 person gets it.

import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { DomainError } from '../src/domain/errors.js';

const BUYERS = 50;

// A throw-away database in memory, so this demo never touches your real data.
const db = openDatabase(':memory:');
const repos = createSqliteRepository(db);
const eventService = createEventService({ repos });
const bookingService = createBookingService({ repos });

const event = await eventService.createEvent('organizer-1', {
  title: 'Last Seat Party',
  city: 'Lagos',
  venue: 'Yaba Hub',
  startsAt: '2026-12-05T17:00:00Z',
});
const tier = await eventService.addTier('organizer-1', event.id, {
  name: 'General',
  priceCents: 500_000,
  capacity: 1,
});
await eventService.publishEvent('organizer-1', event.id);

console.log(`"${event.title}" has ${tier.capacity} seat left.`);
console.log(`${BUYERS} people press Buy at the same moment...\n`);

const outcomes = await Promise.all(
  Array.from({ length: BUYERS }, (_, i) =>
    bookingService
      .book(`buyer-${i + 1}`, { eventId: event.id, tierId: tier.id, quantity: 1 })
      .then(() => 'BOOKED', (error) => (error instanceof DomainError ? error.code : `ERROR: ${error.message}`)),
  ),
);

const count = (label) => outcomes.filter((outcome) => outcome === label).length;
const booked = count('BOOKED');
const soldOut = count('SOLD_OUT');
const other = BUYERS - booked - soldOut;

// What the database really holds, read straight from the tables.
const seatsInBookings = db
  .prepare('SELECT COALESCE(SUM(quantity), 0) AS seats FROM bookings WHERE tier_id = ?')
  .get(tier.id).seats;
const soldColumn = db.prepare('SELECT sold FROM ticket_tiers WHERE id = ?').get(tier.id).sold;

console.log(`Bookings that succeeded:        ${booked}`);
console.log(`Refused with SOLD_OUT:          ${soldOut}`);
if (other > 0) console.log(`Other results:                  ${other}`);
console.log(`Seats for sale:                 ${tier.capacity}`);
console.log(`Seats sold (bookings table):    ${seatsInBookings}`);
console.log(`The tier's "sold" column says:  ${soldColumn}`);

if (seatsInBookings > tier.capacity) {
  console.log(`\nPROBLEM: ${seatsInBookings} seats were sold but only ${tier.capacity} exists.`);
  console.log('The "sold" column was never wrong enough to trip the CHECK, so nothing stopped it.');
} else {
  console.log(`\nFixed: exactly ${booked} booking got the seat, and no seat was sold twice.`);
}

db.close();
