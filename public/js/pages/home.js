// The home page: search, city filter, maximum price and sort.
import { el, formatPrice, formatDate } from '../ui.js';
import { listEvents } from '../api.js';

const form = document.querySelector('#search-form');
const citySelect = document.querySelector('#city');
const results = document.querySelector('#results');
const status = document.querySelector('#status');

function say(message, isError = false) {
  status.textContent = message;
  status.className = isError ? 'error' : '';
}

// The price box is in naira. The API wants whole cents.
function readQuery() {
  const data = new FormData(form);
  const query = { sort: data.get('sort') };
  const q = data.get('q').trim();
  if (q) query.q = q;
  if (data.get('city')) query.city = data.get('city');
  const maxNaira = data.get('maxPrice').trim();
  if (maxNaira) query.maxPriceCents = Math.round(Number(maxNaira) * 100);
  return query;
}

function eventCard(event) {
  const price = event.minPriceCents === null ? 'No tickets yet' : `From ${formatPrice(event.minPriceCents)}`;
  const seats = event.seatsLeft === 0
    ? el('p', { className: 'badge sold-out', text: 'Sold out' })
    : el('p', { text: `${event.seatsLeft} seats left` });
  return el('li', { className: 'card' }, [
    el('h2', {}, [el('a', { href: `/event.html?id=${encodeURIComponent(event.id)}`, text: event.title })]),
    el('p', { text: `${event.city} · ${event.venue}` }),
    el('p', { text: formatDate(event.startsAt) }),
    el('p', { text: price }),
    seats,
  ]);
}

async function load() {
  say('Loading events…');
  results.replaceChildren();
  try {
    const { events } = await listEvents(readQuery());
    say(events.length === 0 ? 'No events match your search.' : `${events.length} event(s) found.`);
    results.append(...events.map(eventCard));
  } catch (error) {
    say(error.message, true);
  }
}

async function start() {
  try {
    const { events } = await listEvents();
    const cities = [...new Set(events.map((e) => e.city))].sort();
    citySelect.append(...cities.map((city) => el('option', { value: city, text: city })));
  } catch (error) {
    say(error.message, true);
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); load(); });
  form.addEventListener('change', load);
  load();
}

start();
