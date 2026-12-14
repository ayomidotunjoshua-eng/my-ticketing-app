// Staff check-in: paste a ticket code (or scan one later into the same box) and submit.
// Every result, good or bad, is added to a log on the page, newest first.
import { el } from '../ui.js';
import { session } from '../session.js';

const status = document.querySelector('#status');
const form = document.querySelector('#checkin-form');
const codeInput = document.querySelector('#code');
const log = document.querySelector('#log');

function say(message, isError = false) {
  status.textContent = message;
  status.className = isError ? 'error' : '';
}

function goToLogin() {
  location.assign('/login.html?next=/checkin.html');
}

const MESSAGE_BY_CODE = {
  INVALID_TICKET: 'Not a valid ticket code.',
  DUPLICATE_SCAN: 'Already checked in.',
  FORBIDDEN: 'Only staff accounts can check people in.',
  UNAUTHENTICATED: 'Please log in again.',
  RATE_LIMITED: 'Too many attempts. Wait a moment and try again.',
};

function addLogLine(text, ok) {
  const line = el('li', { className: `card${ok ? '' : ' error'}`, text });
  log.prepend(line);
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button');
  const code = codeInput.value.trim();
  const eventId = document.querySelector('#eventId').value.trim();
  button.disabled = true;
  say('Checking…');
  try {
    const res = await fetch('/api/checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...session.authHeader() },
      body: JSON.stringify({ code, eventId: eventId || undefined }),
    });
    const data = await res.json();
    if (!res.ok) {
      const errCode = data?.error?.code;
      if (errCode === 'UNAUTHENTICATED') return goToLogin();
      const message = MESSAGE_BY_CODE[errCode] ?? data?.error?.message ?? 'Something went wrong.';
      say(message, true);
      addLogLine(`✗ ${message}`, false);
      return undefined;
    }
    say(`Checked in: ${data.reference}`);
    addLogLine(`✓ Checked in ${data.reference} at ${data.checkedInAt}`, true);
    form.reset();
    codeInput.focus();
  } catch {
    say('Could not reach the server. Check your connection and try again.', true);
  } finally {
    button.disabled = false;
  }
  return undefined;
});

const user = session.user();
if (user === null) {
  goToLogin();
} else if (user.role !== 'staff') {
  say('This page is for staff accounts only.', true);
  form.hidden = true;
}
