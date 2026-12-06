# Build 7 checklist (manual test in the browser)

Run `npm.cmd start`, open http://localhost:3000, and tick each line when it works.
Delete `data/ticketing.db` first if you want a clean start.

## Accounts (S01)
- [ ] Sign up as an Organizer on `/login.html`. I am sent to the organizer dashboard.
- [ ] Sign up with the same email again. I see an error and no second account is made.
- [ ] A password shorter than 8 characters is refused.
- [ ] Log out, then log in with a wrong password. The message says "Wrong email or password".
- [ ] "Show password" switches the dots to readable text and back.

## Organizer (S02, S03, S04, S13)
- [ ] Create an event. It appears in "My events" as a draft, and not on the home page.
- [ ] Add a tier with a price and seats. It shows on the card.
- [ ] Publish the event. It now appears on the home page.
- [ ] Log in as an Attendee and open `/organizer.html`. I see "This page is for organizers".

## Attendee (S06, S07, S13)
- [ ] Logged out, press Book on an event. I am sent to the login page, and I return to the event after signing in.
- [ ] Book 2 tickets. Checkout shows the countdown.
- [ ] Pay with the declined test card (4000 0000 0000 0002). I see an error and can try again.
- [ ] Pay with 4242 4242 4242 4242. I see "Booking confirmed" and a reference code.
- [ ] "My tickets" lists the booking as Paid.
- [ ] Book again and do not pay. "My tickets" shows Not paid yet, and Cancel releases the seats.
- [ ] A second attendee account sees "You have no bookings yet" on "My tickets".

## Automated
- [ ] `npm.cmd test` passes (131 tests).
- [ ] No `.env` or password in `git status`.