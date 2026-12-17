// My tickets: only the bookings of the logged-in user (the server filters them).
// Build 8 adds: pay an unpaid booking, see the refund BEFORE you confirm a cancel,
// and a waitlist section where an offer has a countdown and an Accept button.
import { el, formatPrice, formatDate } from '../ui.js';
import {
 listMyBookings, getEvent, cancelBooking, getTicketCode, previewRefund, pay, listMyWaitlist, acceptOffer,
} from '../api.js';
import { session } from '../session.js';

const status = document.querySelector('#status');
const list = document.querySelector('#bookings');
const waitStatus = document.querySelector('#waitlist-status');
const waitList = document.querySelector('#waitlist');

const DECLINED_TEST_CARD = '4000000000000002'; // this card is always declined
const POLL_MS = 5000; // how often the page looks for new offers and expired holds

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

function statusText(booking) {
  if (booking.status === 'cancelled' && booking.cancelReason === 'expired') {
    return 'Expired (it was not paid in time)';
  }
  if (booking.status === 'refunded') {
    return `Refunded ${formatPrice(booking.refundCents)}`;
  }
  return STATUS_TEXT[booking.status] ?? booking.status;
}

// "mm:ss" until a moment in time, or null when it has passed.
function timeLeft(iso) {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return null;
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

// Looks up each event once. If an event cannot be read any more, we still show the booking.
async function loadEventsFor(items) {
  const events = new Map();
  for (const eventId of new Set(items.map((b) => b.eventId))) {
    try {
      events.set(eventId, await getEvent(eventId));
    } catch (error) {
      if (error.code === 'NETWORK') throw error;
    }
  }
  return events;
}

// ---------- paying an unpaid booking ----------

function payForm(booking) {
  const cardId = `card-${booking.reference}`;
  const card = el('input', {
    id: cardId, type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: 19, required: true,
  });
  const button = el('button', { type: 'submit', text: `Pay ${formatPrice(booking.totalCents)}` });
  const form = el('form', {}, [
    el('label', { for: cardId, text: 'Card number (16 digits)' }),
    card,
    el('p', { className: 'hint', text: 'Test cards: 4242 4242 4242 4242 works. 4000 0000 0000 0002 is always declined.' }),
    button,
  ]);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const digits = card.value.replace(/\D/g, '');
    if (digits.length !== 16) {
      say('Enter a card number with 16 digits.', true);
      return;
    }
    button.disabled = true;
    say('Processing payment\u2026');
    try {
      await pay(booking.reference, { decline: digits === DECLINED_TEST_CARD });
      say('Payment received.');
      await load();
    } catch (error) {
      if (error.code === 'UNAUTHENTICATED') { goToLogin(); return; }
      if (error.code === 'PAYMENT_DECLINED') say('Your card was declined. Check the number or use another card, then press Pay again.', true);
      else say(error.message, true);
      if (error.code === 'BOOKING_EXPIRED') await load();
      else button.disabled = false;
    }
  });
  return form;
}

// ---------- cancelling: the refund is shown BEFORE the person confirms ----------

function cancelArea(booking) {
  const area = el('div', { className: 'cancel-area' });
  const start = el('button', { type: 'button', text: 'Cancel this booking' });
  area.append(start);

  start.addEventListener('click', async () => {
    start.disabled = true;
    say('Checking your refund\u2026');
    try {
      const preview = await previewRefund(booking.reference);
      say('');
      const message = preview.paid
        ? (preview.refundCents > 0
          ? `If you cancel now you get ${formatPrice(preview.refundCents)} back (${preview.percent}% of ${formatPrice(booking.totalCents)}). Your seats are released.`
          : 'If you cancel now you get no refund (the event is too close). Your seats are released.')
        : 'This booking is not paid yet, so nothing is charged or refunded. Your seats are released.';
      const confirm = el('button', { type: 'button', text: 'Yes, cancel it' });
      const keep = el('button', { type: 'button', text: 'Keep my booking' });
      const box = el('div', { className: 'confirm-box', role: 'alertdialog' }, [
        el('p', { className: 'refund-preview', text: message }),
        confirm,
        keep,
      ]);
      area.replaceChildren(box);
      keep.addEventListener('click', () => { area.replaceChildren(start); start.disabled = false; });
      confirm.addEventListener('click', async () => {
        confirm.disabled = true;
        keep.disabled = true;
        say('Cancelling\u2026');
        try {
          const result = await cancelBooking(booking.reference);
          say(result.refundCents > 0
            ? `Booking cancelled. ${formatPrice(result.refundCents)} was refunded.`
            : 'Booking cancelled. Your seats were released.');
          await load();
        } catch (error) {
          if (error.code === 'UNAUTHENTICATED') { goToLogin(); return; }
          say(error.message, true);
          area.replaceChildren(start);
          start.disabled = false;
        }
      });
    } catch (error) {
      if (error.code === 'UNAUTHENTICATED') { goToLogin(); return; }
      say(error.message, true);
      start.disabled = false;
    }
  });
  return area;
}

// ---------- booking cards ----------

function bookingCard(booking, events) {
  const event = events.get(booking.eventId);
  const tier = event?.tiers.find((t) => t.id === booking.tierId);
  const total = booking.totalCents ?? booking.amountCents;
  const parts = [
    el('h3', { text: event ? event.title : 'Event' }),
    el('p', { text: `${booking.quantity} \u00d7 ${tier ? tier.name : 'ticket'}: ${formatPrice(total)}` }),
  ];
  if (event) parts.push(el('p', { text: `${event.city} \u00b7 ${formatDate(event.startsAt)}` }));
  parts.push(
    el('p', { text: `Reference code: ${booking.reference}` }),
    el('p', { text: `Status: ${statusText(booking)}` }),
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
    if (booking.expiresAt) {
      parts.push(el('p', { className: 'countdown', 'data-until': booking.expiresAt, 'data-prefix': 'Pay within ', role: 'timer' }));
    }
    parts.push(payForm(booking));
  }
  if (booking.status === 'pending' || booking.status === 'paid') {
    parts.push(cancelArea(booking));
  }
  return el('li', { className: 'card' }, parts);
}

// ---------- waitlist cards ----------

function waitlistCard(entry, events) {
  const event = events.get(entry.eventId);
  const tier = event?.tiers.find((t) => t.id === entry.tierId);
  const parts = [
    el('h3', { text: event ? event.title : 'Event' }),
    el('p', { text: `${entry.quantity} \u00d7 ${tier ? tier.name : 'ticket'}` }),
  ];
  if (entry.status === 'offered') {
    parts.push(
      el('p', { className: 'badge', text: 'A seat is being held for you' }),
      el('p', { className: 'countdown', 'data-until': entry.offeredUntil, 'data-prefix': 'Offer ends in ', role: 'timer' }),
    );
    const accept = el('button', { type: 'button', text: 'Accept this seat' });
    accept.addEventListener('click', async () => {
      accept.disabled = true;
      say('Accepting your seat\u2026');
      try {
        await acceptOffer(entry.id);
        say('Seat accepted. Pay below before the hold runs out.');
        await load();
      } catch (error) {
        if (error.code === 'UNAUTHENTICATED') { goToLogin(); return; }
        say(error.message, true);
        await load();
      }
    });
    parts.push(accept);
  } else {
    parts.push(el('p', { text: 'You are on the waitlist. We will offer you a seat if one frees up, in order.' }));
  }
  return el('li', { className: 'card' }, parts);
}

// ---------- loading and the countdowns ----------

// Updates every countdown on the page. Returns true if one just reached zero.
function tick() {
  let reachedZero = false;
  for (const node of document.querySelectorAll('[data-until]')) {
    const left = timeLeft(node.getAttribute('data-until'));
    if (left === null) {
      if (node.getAttribute('data-done') !== 'yes') reachedZero = true;
      node.setAttribute('data-done', 'yes');
      node.textContent = 'Time is up';
    } else {
      node.textContent = `${node.getAttribute('data-prefix')}${left}`;
    }
  }
  return reachedZero;
}

let loading = false;

async function load() {
  if (loading) return;
  loading = true;
  try {
    const bookings = await listMyBookings();
    const entries = await listMyWaitlist();
    const events = await loadEventsFor([...bookings, ...entries]);

    list.replaceChildren(...bookings.map((b) => bookingCard(b, events)));
    waitList.replaceChildren(...entries.map((e) => waitlistCard(e, events)));
    waitStatus.textContent = entries.length === 0 ? 'You are not on any waitlist.' : '';
    if (bookings.length === 0 && status.textContent === '') {
      say('You have no bookings yet. Find an event on the home page.');
    }
    tick();
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') { goToLogin(); return; }
    say(error.message, true);
  } finally {
    loading = false;
  }
}

if (!session.isLoggedIn()) {
  goToLogin();
} else {
  say('Loading your tickets\u2026');
  load().then(() => { if (status.textContent === 'Loading your tickets\u2026') say(''); });
  setInterval(() => { if (tick()) load(); }, 1000);
  // Look for new offers and expired holds. Skip while someone is typing a card number.
  setInterval(() => {
    if (!document.activeElement || document.activeElement.tagName !== 'INPUT') load();
  }, POLL_MS);
}
