// The waiters. Each route does four things: find out who is asking, read the input,
// call ONE service function, return the result. No business rules live here.

import { createGuards } from './guards.js';

export function registerApiRoutes(router, {
  eventService,
  bookingService,
  authService,
  checkinService,
  ticketCodeService,
  rateLimiter,
  waitlistService,
}) {
  const { requireUser, requireRole } = createGuards({ authService });

  // ---- accounts
  router.post('/api/auth/signup', async ({ body }) => ({ status: 201, body: await authService.signup(body) }));
  router.post('/api/auth/login', async ({ body }) => ({ status: 200, body: await authService.login(body) }));
  router.get('/api/auth/me', async ({ headers }) => ({ status: 200, body: { user: await requireUser(headers) } }));

  // ---- events
  router.post('/api/events', async ({ headers, body }) => {
    const user = requireRole(await requireUser(headers), 'organizer');
    return { status: 201, body: await eventService.createEvent(user.id, body) };
  });

  router.post('/api/events/:id/tiers', async ({ headers, params, body }) => {
    const user = requireRole(await requireUser(headers), 'organizer');
    return { status: 201, body: await eventService.addTier(user.id, params.id, body) };
  });

  router.post('/api/events/:id/publish', async ({ headers, params }) => {
    const user = requireRole(await requireUser(headers), 'organizer');
    return { status: 200, body: await eventService.publishEvent(user.id, params.id) };
  });

  router.get('/api/events', async ({ query }) => {
    return { status: 200, body: { events: await eventService.searchEvents(query) } };
  });

  // The organizer's own events, drafts included.
  router.get('/api/my/events', async ({ headers }) => {
    const user = requireRole(await requireUser(headers), 'organizer');
    return { status: 200, body: { events: await eventService.listMine(user.id) } };
  });

  // One event. Public for published events; a draft is only for its organizer.
  router.get('/api/events/:id', async ({ headers, params }) => {
    const user = headers.authorization ? await requireUser(headers) : null;
    return { status: 200, body: await eventService.getEvent(user?.id ?? null, params.id) };
  });

  // ---- bookings
  router.get('/api/bookings', async ({ headers }) => {
    const user = await requireUser(headers);
    return { status: 200, body: { bookings: await bookingService.listMine(user.id) } };
  });

  router.get('/api/bookings/:reference', async ({ headers, params }) => {
    const user = await requireUser(headers);
    return { status: 200, body: await bookingService.getMine(user.id, params.reference) };
  });

  router.post('/api/bookings', async ({ headers, body }) => {
    const user = await requireUser(headers);
    return { status: 201, body: await bookingService.book(user.id, body) };
  });

  // Only the owner of a PAID booking can get its ticket code (S14/S15, Build 9).
  if (ticketCodeService) {
    router.get('/api/bookings/:reference/ticket-code', async ({ headers, params }) => {
      const user = await requireUser(headers);
      const booking = await bookingService.getMine(user.id, params.reference);
      return { status: 200, body: { code: ticketCodeService.issue(booking) } };
    });
  }

  router.post('/api/bookings/:reference/pay', async ({ headers, params, body }) => {
    const user = await requireUser(headers);
    return { status: 200, body: await bookingService.pay(user.id, params.reference, body) };
  });

  router.post('/api/bookings/:reference/cancel', async ({ headers, params }) => {
    const user = await requireUser(headers);
    return { status: 200, body: await bookingService.cancel(user.id, params.reference) };
  });

  // Build 8: what would I get back if I cancelled now? (Shown before the attendee confirms.)
  router.get('/api/bookings/:reference/refund-preview', async ({ headers, params }) => {
    const user = await requireUser(headers);
    return { status: 200, body: await bookingService.previewRefund(user.id, params.reference) };
  });

  // ---- staff check-in (Build 9)
  if (checkinService) {
    router.post('/api/checkin', async ({ headers, body, ip }) => {
      const user = requireRole(await requireUser(headers), 'staff');
      rateLimiter?.assertAllowed(`checkin:${ip ?? 'unknown'}`);
      return { status: 200, body: { ...(await checkinService.checkIn(body ?? {})), by: user.email } };
    });
  }

  // ---- waitlist (Build 8). These routes only exist when a waitlist service is given.
  if (waitlistService) {
    router.post('/api/waitlist', async ({ headers, body }) => {
      const user = await requireUser(headers);
      return { status: 201, body: await waitlistService.join(user.id, body) };
    });

    router.get('/api/waitlist/mine', async ({ headers }) => {
      const user = await requireUser(headers);
      return { status: 200, body: { entries: await waitlistService.mine(user.id) } };
    });

    router.post('/api/waitlist/:id/accept', async ({ headers, params }) => {
      const user = await requireUser(headers);
      return { status: 201, body: await waitlistService.accept(user.id, params.id) };
    });
  }
}
