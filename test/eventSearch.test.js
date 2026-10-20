import test from 'node:test';
import assert from 'node:assert/strict';
import { filterEvents, sortEvents, searchEvents } from '../src/domain/eventSearch.js';

let n = 0;
function ev(over) {
  n += 1;
  return {
    id: `id-${String(n).padStart(2, '0')}`, title: 'Event', city: 'Lagos', venue: '',
    startsAt: '2026-12-05T17:00:00.000Z', status: 'published', tierCount: 1,
    minPriceCents: 1000, seatsLeft: 10, ...over,
  };
}
const titles = (list) => list.map((e) => e.title);
const code = (fn) => { try { fn(); } catch (e) { return e.code; } };

const lagos = ev({ title: 'Lagos Tech Meetup', venue: 'Yaba Hub' });
const jazz = ev({ title: 'Abuja Jazz Night', city: 'Abuja', venue: 'Transcorp' });

// ---------- filter ----------
test('S05: search matches title or venue, ignoring case', () => {
  assert.deepEqual(titles(filterEvents([lagos, jazz], { q: 'JAZZ' })), ['Abuja Jazz Night']);
  assert.deepEqual(titles(filterEvents([lagos, jazz], { q: 'yaba' })), ['Lagos Tech Meetup']);
});

test('S05: city matches exactly, ignoring case', () => {
  assert.deepEqual(titles(filterEvents([lagos, jazz], { city: 'lagos' })), ['Lagos Tech Meetup']);
  assert.deepEqual(filterEvents([lagos, jazz], { city: 'lag' }), []);
});

test('S05: maxPriceCents compares with the cheapest tier and drops events with no tiers', () => {
  const cheap = ev({ title: 'Cheap', minPriceCents: 500 });
  const dear = ev({ title: 'Dear', minPriceCents: 9000 });
  const none = ev({ title: 'None', tierCount: 0, minPriceCents: null });
  assert.deepEqual(titles(filterEvents([cheap, dear, none], { maxPriceCents: 500 })), ['Cheap']);
  assert.deepEqual(titles(filterEvents([cheap, dear, none], { maxPriceCents: 0 })), []);
  assert.equal(filterEvents([cheap, dear, none], {}).length, 3);
});

test('S05: a date-only "to" includes the whole day; "from" is inclusive', () => {
  const fivePm = ev({ title: '5PM', startsAt: '2026-12-05T17:00:00.000Z' });
  const nextDay = ev({ title: 'Next', startsAt: '2026-12-06T00:00:00.000Z' });
  assert.deepEqual(titles(filterEvents([fivePm, nextDay], { to: '2026-12-05' })), ['5PM']);
  assert.deepEqual(titles(filterEvents([fivePm, nextDay], { from: '2026-12-06' })), ['Next']);
  assert.deepEqual(titles(filterEvents([fivePm, nextDay], { from: '2026-12-05T17:00:00.000Z', to: '2026-12-05T17:00:00.000Z' })), ['5PM']);
});

test('onlyAvailable drops sold-out events', () => {
  const full = ev({ title: 'Full', seatsLeft: 0 });
  assert.deepEqual(titles(filterEvents([full, lagos], { onlyAvailable: true })), ['Lagos Tech Meetup']);
});

test('S05: bad date, non-integer price give VALIDATION (even on an empty list)', () => {
  assert.equal(code(() => filterEvents([], { from: 'tomorrow-ish' })), 'VALIDATION');
  assert.equal(code(() => filterEvents([], { to: '2026-02-30' })), 'VALIDATION');
  assert.equal(code(() => filterEvents([lagos], { maxPriceCents: 10.5 })), 'VALIDATION');
  assert.equal(code(() => filterEvents([lagos], { maxPriceCents: -1 })), 'VALIDATION');
  assert.equal(code(() => filterEvents([lagos], { maxPriceCents: '500' })), 'VALIDATION');
});

// ---------- sort ----------
test('sort by date: earliest first, same time falls back to title', () => {
  const late = ev({ title: 'A late', startsAt: '2026-12-09T10:00:00.000Z' });
  const b = ev({ title: 'B', startsAt: '2026-12-01T10:00:00.000Z' });
  const a = ev({ title: 'a', startsAt: '2026-12-01T10:00:00.000Z' });
  assert.deepEqual(titles(sortEvents([late, b, a], 'date')), ['a', 'B', 'A late']);
});

test('sort by price: cheapest first, no price last', () => {
  const none = ev({ title: 'None', minPriceCents: null, tierCount: 0 });
  const dear = ev({ title: 'Dear', minPriceCents: 9000 });
  const cheap = ev({ title: 'Cheap', minPriceCents: 100 });
  const free = ev({ title: 'Free', minPriceCents: 0 });
  assert.deepEqual(titles(sortEvents([none, dear, cheap, free], 'price')), ['Free', 'Cheap', 'Dear', 'None']);
});

test('sort by availability: most seats left first', () => {
  const x = ev({ title: 'X', seatsLeft: 2 });
  const y = ev({ title: 'Y', seatsLeft: 50 });
  assert.deepEqual(titles(sortEvents([x, y], 'availability')), ['Y', 'X']);
});

test('ties break by title, then id, whatever the input order', () => {
  const p = ev({ title: 'Same', id: 'a' });
  const q = ev({ title: 'Same', id: 'b' });
  assert.deepEqual(sortEvents([q, p], 'price').map((e) => e.id), ['a', 'b']);
  assert.deepEqual(sortEvents([p, q], 'price').map((e) => e.id), ['a', 'b']);
});

test('an unknown sortBy is VALIDATION; empty list is fine', () => {
  assert.equal(code(() => sortEvents([lagos], 'popularity')), 'VALIDATION');
  assert.deepEqual(sortEvents([], 'date'), []);
  assert.deepEqual(searchEvents([], { q: 'x' }, 'price'), []);
});

// ---------- purity ----------
test('S05: searching, filtering and sorting never change the original list or its items', () => {
  const list = [
    ev({ title: 'C', minPriceCents: 300 }), ev({ title: 'A', minPriceCents: 100 }), ev({ title: 'B', minPriceCents: 200 }),
  ];
  const snapshot = JSON.stringify(list);
  const order = list.map((e) => e.id);
  sortEvents(list, 'price');
  filterEvents(list, { q: 'a' });
  const out = searchEvents(list, { maxPriceCents: 250 }, 'price');
  assert.equal(JSON.stringify(list), snapshot);
  assert.deepEqual(list.map((e) => e.id), order);
  assert.notEqual(out, list);
  assert.deepEqual(titles(out), ['A', 'B']);
});

test('searchEvents = filter then sort, defaulting to date', () => {
  const a = ev({ title: 'A', startsAt: '2026-12-02T10:00:00.000Z' });
  const b = ev({ title: 'B', startsAt: '2026-12-01T10:00:00.000Z' });
  assert.deepEqual(titles(searchEvents([a, b])), ['B', 'A']);
});
