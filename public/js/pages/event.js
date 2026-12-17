// One event: its tiers, a quantity picker, then checkout with a countdown.
// Build 8 adds: a "Join waitlist" button on sold-out tiers, and a hold countdown
// that follows the time the SERVER gave the booking (expiresAt).
import { el, formatPrice, formatDate } from '../ui.js';
import { getEvent, createBooking, pay, joinWaitlist } from '../api.js';

const HOLD_SECONDS = 15 * 60; // only used if the server does not send expiresAt
const MAX_PER_BOOKING = 10;
const DECLINED_TEST_CARD = '4000000000000002'; // this card is always declined

const app = document.querySelector('#app');
const status = document.querySelector('#status');

function say(message, isError = false) {
  status.textContent = message;
  status.className = isError ? 'error' : '';
}

// A sold-out tier: no quantity, just a way to join the line.
function soldOutRow(event, tier) {
  const join = el('button', { type: 'button', text: 'Join waitlist' });
  const note = el('p', { className: 'hint', text: 'If a seat frees up, the first person in line gets it for a short time.' });
  join.addEventListener('click', async () => {
    join.disabled = true;
    say('Joining the waitlist\u2026');
    try {
      await joinWaitlist({ eventId: event.id, tierId: tier.id, quantity: 1 });
      say('You joined the waitlist. If a seat frees up you will see an offer on My tickets.');
      join.replaceWith(el('a', { href: '/tickets.html', text: 'See my waitlist' }));
    } catch (error) {
      if (error.code === 'ALREADY_ON_WAITLIST') {
        say('You are already on the waitlist for this ticket. Watch My tickets for an offer.', true);
        join.replaceWith(el('a', { href: '/tickets.html', text: 'See my waitlist' }));
      } else if (error.code === 'NOT_SOLD_OUT') {
        say('A seat just became free. Please try booking again.', true);
        load();
      } else {
        say(error.message, true);
        join.disabled = false;
      }
    }
  });
  return el('li', { className: 'card' }, [
    el('h3', { text: tier.name }),
    el('p', { text: formatPrice(tier.priceCents) }),
    el('p', { className: 'badge sold-out', text: 'Sold out' }),
    join,
    note,
  ]);
}

function tierRow(event, tier) {
  if (tier.seatsLeft === 0) return soldOutRow(event, tier);
  const max = Math.min(MAX_PER_BOOKING, tier.seatsLeft);
  const qtyId = `qty-${tier.id}`;
  const qty = el('input', { id: qtyId, type: 'number', min: 1, max, step: 1, value: 1 });
  const button = el('button', { type: 'button', text: 'Book' });
  button.addEventListener('click', async () => {
    const quantity = Number(qty.value);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > max) {
      say(`Choose a whole number of tickets from 1 to ${max}.`, true);
      return;
    }
    button.disabled = true;
    say('Booking\u2026');
    try {
      const booking = await createBooking({ eventId: event.id, tierId: tier.id, quantity });
      say('');
      showCheckout(tier, booking);
    } catch (error) {
      say(error.message, true);
      if (error.code === 'SOLD_OUT') load(); else button.disabled = false;
    }
  });
  return el('li', { className: 'card' }, [
    el('h3', { text: tier.name }),
    el('p', { text: formatPrice(tier.priceCents) }),
    el('p', { text: `${tier.seatsLeft} seats left` }),
    el('label', { for: qtyId, text: `Quantity for ${tier.name} (1 to ${max})` }),
    qty,
    button,
  ]);
}

function showEvent(event) {
  document.title = `${event.title} \u00b7 Event Ticketing`;
  app.replaceChildren(
    el('h1', { text: event.title }),
    el('p', { text: `${event.city} \u00b7 ${event.venue}` }),
    el('p', { text: formatDate(event.startsAt) }),
    el('h2', { text: 'Tickets' }),
    el('ul', { className: 'cards' }, event.tiers.map((tier) => tierRow(event, tier))),
  );
}

function showCheckout(tier, booking) {
  const timer = el('p', { className: 'countdown', role: 'timer' });
  const cardInput = el('input', {
    id: 'card', name: 'card', type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: 19, required: true,
  });
  const payButton = el('button', { type: 'submit', text: `Pay ${formatPrice(booking.totalCents)}` });
  const form = el('form', {}, [
    el('label', { for: 'card', text: 'Card number (16 digits)' }),
    cardInput,
    el('p', { className: 'hint', text: 'Test cards: 4242 4242 4242 4242 works. 4000 0000 0000 0002 is always declined.' }),
    payButton,
  ]);
  let expired = false;

  // The server decides when the hold ends. The page only shows it.
  const deadline = booking.expiresAt ? new Date(booking.expiresAt).getTime() : Date.now() + HOLD_SECONDS * 1000;
  const tick = () => {
    const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const mm = String(Math.floor(left / 60)).padStart(2, '0');
    const ss = String(left % 60).padStart(2, '0');
    timer.textContent = `Seats held for ${mm}:${ss}`;
    if (left === 0) {
      clearInterval(interval);
      expired = true;
      payButton.disabled = true;
      cardInput.disabled = true;
      say('Your hold ran out, so these seats are not reserved for you any more. Please start again.', true);
      app.append(el('button', { type: 'button', text: 'Start again', onclick: () => location.reload() }));
    }
  };
  const interval = setInterval(tick, 1000);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (expired) return;
    const digits = cardInput.value.replace(/\D/g, '');
    if (digits.length !== 16) {
      say('Enter a card number with 16 digits.', true);
      return;
    }
    payButton.disabled = true;
    say('Processing payment\u2026');
    try {
      const paid = await pay(booking.reference, { decline: digits === DECLINED_TEST_CARD });
      clearInterval(interval);
      showPaid(paid);
    } catch (error) {
      if (error.code === 'PAYMENT_DECLINED') {
        say('Your card was declined. Check the number or use another card, then press Pay again.', true);
      } else if (error.code === 'BOOKING_EXPIRED') {
        clearInterval(interval);
        expired = true;
        say('Your hold ran out, so these seats were released. Please start again.', true);
        app.append(el('button', { type: 'button', text: 'Start again', onclick: () => location.reload() }));
        return;
      } else {
        say(error.message, true);
      }
      if (!expired) payButton.disabled = false;
    }
  });

  app.replaceChildren(
    el('h1', { text: 'Checkout' }),
    el('p', { text: `Reference code: ${booking.reference}` }),
    el('p', { text: `${booking.quantity} \u00d7 ${tier.name}: ${formatPrice(booking.totalCents)}` }),
    timer,
    form,
  );
  tick();
}

function showPaid(booking) {
  say('Payment received.');
  app.replaceChildren(
    el('h1', { text: 'Booking confirmed' }),
    el('p', { text: `Your reference code is ${booking.reference}. Keep it safe.` }),
    el('p', { text: `Paid: ${formatPrice(booking.totalCents)}` }),
    el('p', { className: 'hint', text: 'Plans changed? You can cancel on My tickets. The refund depends on how close the event is.' }),
    el('a', { href: '/tickets.html', text: 'My tickets' }),
    ' ',
    el('a', { href: '/', text: 'Back to events' }),
  );
}

async function load() {
  const id = new URLSearchParams(location.search).get('id');
  if (!id) {
    say('No event was chosen.', true);
    return;
  }
  say('Loading event\u2026');
  try {
    showEvent(await getEvent(id));
    say('');
  } catch (error) {
    say(error.message, true);
  }
}

load();
