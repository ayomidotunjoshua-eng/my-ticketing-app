// The login page: log in, sign up, or log out.
import { login, signup, logout } from '../api.js';
import { session } from '../session.js';

const status = document.querySelector('#status');
const forms = document.querySelector('#forms');
const already = document.querySelector('#already');
const alreadyText = document.querySelector('#already-text');

function say(message, isError = false) {
  status.textContent = message;
  status.className = isError ? 'error' : '';
}

// Where to go after logging in. Only a path on THIS site is allowed (never another website).
function nextPage(user) {
  const next = new URLSearchParams(location.search).get('next');
  if (next && next.startsWith('/') && !next.startsWith('//')) return next;
  return user.role === 'organizer' ? '/organizer.html' : '/';
}

function showState() {
  const user = session.user();
  forms.hidden = user !== null;
  already.hidden = user === null;
  if (user) alreadyText.textContent = `You are logged in as ${user.email} (${user.role}).`;
}

// Runs one form: shows "please wait", calls the API, shows an error or moves on.
function handle(form, action) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const data = Object.fromEntries(new FormData(form));
    button.disabled = true;
    say('Please wait…');
    try {
      const user = await action(data);
      say('Success. Taking you there…');
      location.assign(nextPage(user));
    } catch (error) {
      say(error.message, true);
      button.disabled = false;
    }
  });
}

// "Show password" boxes: switch a password box between dots and readable text.
for (const box of document.querySelectorAll('input[data-target]')) {
  box.addEventListener('change', () => {
    document.querySelector(`#${box.dataset.target}`).type = box.checked ? 'text' : 'password';
  });
}

handle(document.querySelector('#login-form'), login);
handle(document.querySelector('#signup-form'), signup);

document.querySelector('#logout').addEventListener('click', () => {
  logout();
  say('You are logged out.');
  showState();
});

showState();