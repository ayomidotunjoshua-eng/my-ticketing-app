// The organizer dashboard: create events, add ticket tiers, publish.
// Everything here is only a convenience. The SERVER decides who may do what.
import { el, formatPrice, formatDate } from '../ui.js';
import { listMyEvents, createEvent, addTier, publishEvent, logout } from '../api.js';
import { session } from '../session.js';

const status = document.querySelector('#status');
const panel = document.querySelector('#panel');
const eventsList = document.querySelector('#events');
const createForm = document.querySelector('#create-form');

function say(message, isError = false) {
  status.textContent = message;
  status.className = isError ? 'error' : '';
}

function goToLogin() {
  location.assign('/login.html?next=/organizer.html');
}

// Runs one action: shows what is happening, then reloads the list or shows the error.
async function run(message, action) {
  say(message);
  try {
    await action();
    say('Done.');
    await loadEvents();
    return true;
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') return goToLogin();
    say(error.message, true);
    return false;
  }
}

function field(id, labelText, input) {
  return el('div', { className: 'field' }, [el('label', { for: id, text: labelText }), input]);
}

function tierForm(event) {
  const id = (name) => `${name}-${event.id}`;
  const form = el('form', {}, [
    field(id('tier-name'), 'Tier name', el('input', { id: id('tier-name'), name: 'name', required: true })),
    field(id('tier-price'), 'Price (₦)', el('input', { id: id('tier-price'), name: 'price', type: 'number', min: 0, step: 'any', required: true })),
    field(id('tier-cap'), 'Seats', el('input', { id: id('tier-cap'), name: 'capacity', type: 'number', min: 1, step: 1, required: true })),
    el('button', { type: 'submit', text: 'Add tier' }),
  ]);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    // The box is in naira. The API wants whole cents.
    const priceCents = Math.round(Number(data.price) * 100);
    const ok = await run('Adding tier…', () => addTier(event.id, { name: data.name, priceCents, capacity: Number(data.capacity) }));
    if (ok) form.reset();
  });
  return form;
}

function eventCard(event) {
  const isDraft = event.status !== 'published';
  const tiers = event.tiers.length === 0
    ? [el('li', { text: 'No tiers yet. Add one before you publish.' })]
    : event.tiers.map((t) => el('li', { text: `${t.name}: ${formatPrice(t.priceCents)}, ${t.sold} of ${t.capacity} sold` }));

  const parts = [
    el('h3', { text: event.title }),
    el('p', { text: `${event.city} · ${event.venue}` }),
    el('p', { text: formatDate(event.startsAt) }),
    el('p', { text: isDraft ? 'Status: draft (not public)' : 'Status: published' }),
    el('ul', {}, tiers),
    tierForm(event),
  ];
  if (isDraft) {
    const publish = el('button', { type: 'button', text: 'Publish', disabled: event.tiers.length === 0 });
    publish.addEventListener('click', () => run('Publishing…', () => publishEvent(event.id)));
    parts.push(publish);
  }
  return el('li', { className: 'card' }, parts);
}

async function loadEvents() {
  try {
    const events = await listMyEvents();
    eventsList.replaceChildren(...events.map(eventCard));
    if (events.length === 0) say('You have no events yet. Create your first one above.');
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') return goToLogin();
    say(error.message, true);
  }
  return undefined;
}

createForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(createForm));
  const startsAt = data.startsAt ? new Date(data.startsAt).toISOString() : '';
  const ok = await run('Creating event…', () => createEvent({ title: data.title, city: data.city, venue: data.venue, startsAt }));
  if (ok) createForm.reset();
});

document.querySelector('#logout').addEventListener('click', () => {
  logout();
  location.assign('/login.html');
});

const user = session.user();
if (user === null) {
  goToLogin();
} else if (user.role !== 'organizer') {
  say('This page is for organizers. Sign up with an organizer account to use it.', true);
} else {
  panel.hidden = false;
  document.querySelector('#who').textContent = `Logged in as ${user.email}.`;
  say('Loading your events…');
  loadEvents();
}
