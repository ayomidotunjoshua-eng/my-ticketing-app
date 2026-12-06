// The menu in the page header. It only decides which links to SHOW.
// The server still checks every request, so hiding a link is never the security.
import { session } from './session.js';
import { logout } from './api.js';

const style = document.createElement('style');
style.textContent = `
  header { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem 1.25rem; }
  header nav { margin-left: auto; display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1rem; }
  header nav a { color: #fff; }
`;
document.head.append(style);

const header = document.querySelector('header');
const user = session.user();

function link(href, text) {
  const a = document.createElement('a');
  a.href = href;
  a.textContent = text;
  return a;
}

const nav = document.createElement('nav');
nav.setAttribute('aria-label', 'Main menu');
nav.append(link('/', 'Events'));

if (user === null) {
  nav.append(link('/login.html', 'Log in'));
} else {
  nav.append(link('/tickets.html', 'My tickets'));
  if (user.role === 'organizer') nav.append(link('/organizer.html', 'Organizer'));
  const out = document.createElement('button');
  out.type = 'button';
  out.textContent = `Log out (${user.email})`;
  out.addEventListener('click', () => {
    logout();
    location.assign('/');
  });
  nav.append(out);
}
header?.append(nav);
