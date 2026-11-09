// Run with: npm run seed
// Puts a few events in the database. It only works once: if there are events already,
// it does nothing, so you can run it again without making copies.

import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

const db = openDatabase();
const repos = createSqliteRepository(db);

const existing = await repos.listEventSummaries({ publishedOnly: false });
if (existing.length > 0) {
  console.log(`The database already has ${existing.length} event(s). Nothing was added.`);
} else {
  const events = [
    {
      title: 'Lagos Tech Meetup',
      city: 'Lagos',
      venue: 'Yaba Hub',
      startsAt: '2026-12-05T17:00:00Z',
      tiers: [
        { name: 'General', priceCents: 500_000, capacity: 100 },
        { name: 'VIP', priceCents: 1_500_000, capacity: 20 },
      ],
    },
    {
      title: 'Abuja Jazz Night',
      city: 'Abuja',
      venue: 'City Cultural Centre',
      startsAt: '2026-12-19T19:00:00Z',
      tiers: [{ name: 'General', priceCents: 800_000, capacity: 150 }],
    },
    {
      title: 'Port Harcourt Food Fair',
      city: 'Port Harcourt',
      venue: 'Rivers Expo Hall',
      startsAt: '2027-01-16T10:00:00Z',
      tiers: [{ name: 'Entry', priceCents: 200_000, capacity: 300 }],
    },
  ];

  for (const { tiers, ...details } of events) {
    const event = await repos.createEvent({ ...details, organizerId: 'organizer-1' });
    for (const tier of tiers) {
      await repos.addTier(event.id, tier);
    }
    await repos.publishEvent(event.id);
    console.log(`Added "${event.title}" with ${tiers.length} tier(s).`);
  }
}

db.close();
