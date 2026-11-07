// The waiters. Each route does three things: read the input, call ONE service function,
// return the result. No business rules live here.

import { DomainError } from '../domain/errors.js';

// Until Build 7 there is no login. The caller says who they are with an x-user-id header.
function requireUserId(headers) {
  const value = headers['x-user-id'];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('The x-user-id header is required', 'FORBIDDEN');
  }
  return value.trim();
}

export function registerApiRoutes(router, { eventService, bookingService }) {
  router.post('/api/events', async ({ headers, body }) => {
    const userId = requireUserId(headers);
    return { status: 201, body: await eventService.createEvent(userId, body) };
  });

  router.post('/api/events/:id/tiers', async ({ headers, params, body }) => {
    requireUserId(headers);
    return { status: 201, body: await eventService.addTier(params.id, body) };
  });

  router.post('/api/events/:id/publish', async ({ headers, params }) => {
    requireUserId(headers);
    return { status: 200, body: await eventService.publishEvent(params.id) };
  });

  router.get('/api/events', async ({ query }) => {
    return { status: 200, body: { events: await eventService.searchEvents(query) } };
  });

  router.post('/api/bookings', async ({ headers, body }) => {
    const userId = requireUserId(headers);
    return { status: 201, body: await bookingService.book(userId, body) };
  });

  router.post('/api/bookings/:reference/pay', async ({ headers, params, body }) => {
    const userId = requireUserId(headers);
    return { status: 200, body: await bookingService.pay(userId, params.reference, body) };
  });

  router.post('/api/bookings/:reference/cancel', async ({ headers, params }) => {
    const userId = requireUserId(headers);
    return { status: 200, body: await bookingService.cancel(userId, params.reference) };
  });
}
