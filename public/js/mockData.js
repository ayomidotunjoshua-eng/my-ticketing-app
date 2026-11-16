// Fake events. Each one has the same shape as the real API's "one event" answer.
// Prices are whole cents: 500000 means ₦5,000.
const organizerId = 'organizer-1';

export const MOCK_EVENTS = [
  { id: 'evt-lagos-tech', organizerId, title: 'Lagos Tech Night', city: 'Lagos', venue: 'Yaba Hub',
    startsAt: '2026-12-05T17:00:00.000Z', status: 'published',
    tiers: [
      { id: 'tier-lagos-general', name: 'General', priceCents: 500000, capacity: 100, sold: 40 },
      { id: 'tier-lagos-vip', name: 'VIP', priceCents: 1500000, capacity: 10, sold: 10 }, // sold out
    ] },
  { id: 'evt-abuja-jazz', organizerId, title: 'Abuja Jazz Night', city: 'Abuja', venue: 'Jabi Lake Park',
    startsAt: '2026-12-12T19:00:00.000Z', status: 'published',
    tiers: [{ id: 'tier-jazz-regular', name: 'Regular', priceCents: 250000, capacity: 200, sold: 150 }] },
  { id: 'evt-ph-food', organizerId, title: 'Port Harcourt Food Fair', city: 'Port Harcourt', venue: 'Pleasure Park',
    startsAt: '2026-12-19T11:00:00.000Z', status: 'published',
    tiers: [{ id: 'tier-food-entry', name: 'Entry', priceCents: 100000, capacity: 300, sold: 120 }] },
  { id: 'evt-lagos-comedy', organizerId, title: 'Lagos Comedy Show', city: 'Lagos', venue: 'Terra Kulture',
    startsAt: '2027-01-09T18:00:00.000Z', status: 'published',
    tiers: [{ id: 'tier-comedy-standard', name: 'Standard', priceCents: 300000, capacity: 50, sold: 50 }] }, // all sold out
  { id: 'evt-abuja-summit', organizerId, title: 'Abuja Startup Summit', city: 'Abuja', venue: 'Bolton White Hotel',
    startsAt: '2027-01-23T09:00:00.000Z', status: 'published',
    tiers: [{ id: 'tier-summit-early', name: 'Early bird', priceCents: 800000, capacity: 80, sold: 20 }] },
];
