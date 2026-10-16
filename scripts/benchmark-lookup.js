import { performance } from 'node:perf_hooks';

const BOOKINGS = 100_000;
const LOOKUPS = 500;
const bookings = Array.from({ length: BOOKINGS }, (_, index) => ({
  reference: `REF-${String(index).padStart(6, '0')}`,
  id: index,
}));
const bookingsByReference = new Map(
  bookings.map((booking) => [booking.reference, booking]),
);
const targets = Array.from(
  { length: LOOKUPS },
  (_, index) => bookings[BOOKINGS - LOOKUPS + index].reference,
);

let checksum = 0;
const mapStart = performance.now();
for (const reference of targets) {
  checksum += bookingsByReference.get(reference).id;
}
const mapMilliseconds = performance.now() - mapStart;

const arrayStart = performance.now();
for (const reference of targets) {
  checksum += bookings.find((booking) => booking.reference === reference).id;
}
const arrayMilliseconds = performance.now() - arrayStart;

console.log(`Looked up ${LOOKUPS} bookings among ${BOOKINGS}.`);
console.log(`Map.get:     ${mapMilliseconds.toFixed(3)} ms`);
console.log(`Array.find:  ${arrayMilliseconds.toFixed(3)} ms`);
console.log(`(checksum ${checksum}; Map lookup is O(1) on average, Array.find is O(n).)`);
