# Security checklist (Build 9)

What we protect, and how. Tick a line when it is true in the running project.
`[x]` = done and tested. `[ ]` = still to connect or check.

## Passwords and logins
- [x] Passwords are never stored. Only a scrypt hash with a random salt is stored (`src/lib/password.js`).
- [x] A wrong password and an unknown email give the same error, so nobody can find out which emails exist.
- [x] Login tokens are signed (HS256), they expire, and any other algorithm is refused (`src/lib/token.js`).
- [ ] Login attempts are limited per IP address (`src/lib/rateLimit.js`, wired into the login route).

## Who may do what
- [x] The role and the owner are checked on the server, never only in the page (`src/http/guards.js`).
- [x] A person can only read, pay and cancel their own bookings. Another person's booking gives FORBIDDEN.
- [x] An organizer can only change their own events.
- [ ] Only staff can use check-in, and only for events they are assigned to.

## Ticket codes (QR)
- [x] The code is signed with HMAC-SHA256 and compared in constant time (`src/lib/ticketToken.js`).
- [x] The code holds only the booking reference and the time it was made. No name, no email.
- [x] It uses its own secret (TICKET_SECRET), different from the login secret.
- [ ] A cancelled or refunded booking's code is rejected at check-in.
- [ ] A code that was already used is rejected as a duplicate, and shows when it was first used.
- [ ] Two staff scanning the same code at the same moment: exactly one is admitted (one atomic UPDATE).
- [ ] Check-in attempts are limited per IP address.

## Secrets
- [x] `.env` is in `.gitignore`. `git ls-files .env` prints nothing.
- [x] `.env.example` has only placeholders.
- [x] There is no default secret in the code. The server refuses to start without TOKEN_SECRET.
- [ ] The server also refuses to start without TICKET_SECRET.

## The browser
- [x] Pages use `textContent`, never `innerHTML`, for data that comes from users.
- [x] Every response carries a Content-Security-Policy that allows scripts only from our own files, plus X-Content-Type-Options, Referrer-Policy, X-Frame-Options and Permissions-Policy (`src/http/securityHeaders.js`).
- [ ] The headers are switched on in `src/http/app.js`, and `curl.exe -i http://localhost:3000/` shows them.

## The database and the server
- [x] Every SQL query uses placeholders (`?`), never joined strings.
- [x] The last-ticket problem is fixed in the database with one atomic UPDATE.
- [x] Errors always have the same shape, and a stack trace never reaches the client.

## Known limits (we know about them, and they are not hidden)
- Sign-up lets anyone choose the organizer or staff role. A real product would approve those roles.
- The login token lives in localStorage. The Content-Security-Policy and `textContent` reduce the risk of a script stealing it, but do not remove it.
- `style-src` allows inline styles, because a few small styles are set from JavaScript and in `login.html`.
- The rate limiter keeps its counts in memory, so it resets when the server restarts and is per server process.
- There is no HTTPS in local development. A real deployment must use it.
- Payments are mock payments. No real money moves.
