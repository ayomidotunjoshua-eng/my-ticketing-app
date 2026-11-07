import {
  addTier,
  bookTickets,
  cancelBooking,
  createEvent,
  createStore,
  findBookingByReference,
  joinWaitlist,
} from '../src/domain/inventory.js';
import { DomainError } from '../src/domain/errors.js';

const store = createStore();
const event = createEvent(store, {
  title: 'Summer Sounds',
  city: 'Lagos',
  venue: 'Landmark Centre',
  startsAt: '2026-12-05T17:00:00Z',
});
const tier = addTier(store, event.id, {
  name: 'General admission',
  priceCents: 2500,
  capacity: 3,
});

const adaBooking = bookTickets(store, {
  eventId: event.id,
  tierId: tier.id,
  attendeeName: 'Ada',
  quantity: 2,
});
console.log(`Ada books 2 of ${tier.capacity} seats (${adaBooking.reference}).`);

try {
  bookTickets(store, {
    eventId: event.id,
    tierId: tier.id,
    attendeeName: 'Bayo',
    quantity: 2,
  });
} catch (error) {
  if (!(error instanceof DomainError) || error.code !== 'SOLD_OUT') {
    throw error;
  }
  console.log(`Bayo is refused: ${error.code} (only 1 seat remains).`);
}

const finalBooking = bookTickets(store, {
  eventId: event.id,
  tierId: tier.id,
  attendeeName: 'Chika',
  quantity: 1,
});
console.log(`Chika books the final seat; the event is sold out.`);

const firstWaitlistEntry = joinWaitlist(store, {
  eventId: event.id,
  tierId: tier.id,
  attendeeName: 'Dara',
});
const secondWaitlistEntry = joinWaitlist(store, {
  eventId: event.id,
  tierId: tier.id,
  attendeeName: 'Emeka',
});
console.log(`${firstWaitlistEntry.attendeeName} and ${secondWaitlistEntry.attendeeName} join the waitlist.`);

const foundBooking = findBookingByReference(store, adaBooking.reference);
console.log(`Booking lookup finds ${foundBooking.attendeeName} (${foundBooking.reference}).`);

cancelBooking(store, adaBooking.reference);
const nextInLine = store.waitlistsByTier.get(tier.id).peek();
console.log(`Ada cancels and frees 2 seats. Next in line: ${nextInLine.attendeeName}.`);

if (finalBooking.status !== 'pending') {
  throw new DomainError('The final-seat booking should still be active', 'INVALID_STATE');
}
