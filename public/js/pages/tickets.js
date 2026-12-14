// My tickets: only the bookings of the logged-in user (the server filters them).
import { el, formatPrice, formatDate } from '../ui.js';
import { listMyBookings, getEvent, cancelBooking, getTicketCode } from '../api.js';
import { session } from '../session.js';

const status = document.querySelector('#status');
const list = document.querySelector('#bookings');

function say(message, isError = false) {
  status.textContent = message;
  status.className = isError ? 'error' : '';
}

function goToLogin() {
  location.assign('/login.html?next=/tickets.html');
}

const STATUS_TEXT = {
  pending: 'Not paid yet',
  paid: 'Paid',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
  checked_in: 'Checked in',
};

// Looks up each event once. If an event cannot be read any more, we still show the booking.
async function loadEventsFor(bookings) {
  const events = new Map();
  for (const eventId of new Set(bookings.map((b) => b.eventId))) {
    try {
      events.set(eventId, await getEvent(eventId));
    } catch (error) {
      if (error.code === 'NETWORK') throw error;
    }
  }
  return events;
}

function bookingCard(booking, events) {
  const event = events.get(booking.eventId);
  const tier = event?.tiers.find((t) => t.id === booking.tierId);
  const total = booking.totalCents ?? booking.amountCents;
  const parts = [
    el('h3', { text: event ? event.title : 'Event' }),
    el('p', { text: `${booking.quantity} × ${tier ? tier.name : 'ticket'}: ${formatPrice(total)}` }),
  ];
  if (event) parts.push(el('p', { text: `${event.city} · ${formatDate(event.startsAt)}` }));
  parts.push(
    el('p', { text: `Reference code: ${booking.reference}` }),
    el('p', { text: `Status: ${STATUS_TEXT[booking.status] ?? booking.status}` }),
  );
  if (booking.status === 'paid') {
    // The code is fetched only when asked for, and shown as text to copy (no QR image yet).
    const show = el('button', { type: 'button', text: 'Show my ticket code' });
    const codeBox = el('p', { text: '' });
    show.addEventListener('click', async () => {
      show.disabled = true;
      try {
        codeBox.textContent = `Ticket code (show this to staff at the door): ${await getTicketCode(booking.reference)}`;
      } catch (error) {
        if (error.code === 'UNAUTHENTICATED') return goToLogin();
        codeBox.textContent = error.message;
        codeBox.className = 'error';
        show.disabled = false;
      }
      return undefined;
    });
    parts.push(show, codeBox);
  }
  if (booking.status === 'pending') {
    const cancel = el('button', { type: 'button', text: 'Cancel this booking' });
    cancel.addEventListener('click', async () => {
      cancel.disabled = true;
      say('Cancelling…');
      try {
        await cancelBooking(booking.reference);
        say('Booking cancelled. Your seats were released.');
        await load();
      } catch (error) {
        if (error.code === 'UNAUTHENTICATED') return goToLogin();
        say(error.message, true);
        cancel.disabled = false;
      }
      return undefined;
    });
    parts.push(cancel);
  }
  return el('li', { className: 'card' }, parts);
}

async function load() {
  try {
    const bookings = await listMyBookings();
    if (bookings.length === 0) {
      list.replaceChildren();
      say('You have no bookings yet. Find an event on the home page.');
      return;
    }
    const events = await loadEventsFor(bookings);
    list.replaceChildren(...bookings.map((b) => bookingCard(b, events)));
    if (status.className !== 'error' && !status.textContent.startsWith('Booking cancelled')) say('');
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') return goToLogin();
    say(error.message, true);
  }
  return undefined;
}

if (!session.isLoggedIn()) {
  goToLogin();
} else {
  say('Loading your tickets…');
  load();
}
