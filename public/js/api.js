// The ONLY file the pages use to talk to the server. It calls the real API with fetch.
// A failure is always an ApiError with the same `code` the server sends,
// so pages can show a message without knowing about HTTP.
import { session } from './session.js';

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

// Sends the visitor to the login page and remembers the page to come back to.
function sendToLogin() {
  if (typeof location === 'undefined' || location.pathname === '/login.html') return;
  location.assign(`/login.html?next=${encodeURIComponent(location.pathname + location.search)}`);
}

// One place that sends a request and turns every failure into an ApiError.
// auth: 'none' = never send the token, 'optional' = send it if we have one, 'required' = send it.
async function request(method, path, { body, auth = 'required' } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth !== 'none') Object.assign(headers, session.authHeader());

  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError('NETWORK', 'Could not reach the server. Check your connection and try again.', 0);
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    // an answer that is not JSON is handled below
  }

  if (!res.ok) {
    const error = new ApiError(data?.error?.code ?? 'INTERNAL', data?.error?.message ?? 'Something went wrong', res.status);
    if (error.code === 'UNAUTHENTICATED') {
      session.clear(); // the saved token is no longer good
      if (auth === 'optional') return request(method, path, { body, auth: 'none' }); // public page: try again as a visitor
      sendToLogin(); // a protected action needs a login: go there, and come back afterwards
    }
    throw error;
  }
  return data;
}

// ---- accounts
async function startSession(path, body) {
  const result = await request('POST', path, { body, auth: 'none' });
  session.save(result);
  return result.user;
}
export const signup = ({ email, password, role }) => startSession('/api/auth/signup', { email, password, role });
export const login = ({ email, password }) => startSession('/api/auth/login', { email, password });
export const logout = () => session.clear();
export const getMe = async () => (await request('GET', '/api/auth/me')).user;

// ---- events (public)
// query: { q, city, maxPriceCents, sort }  ->  { events: [summary, ...] }
export function listEvents(query = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const text = params.toString();
  return request('GET', `/api/events${text ? `?${text}` : ''}`, { auth: 'none' });
}

// One event with its tiers. An organizer can also open their own draft.
export const getEvent = (eventId) => request('GET', `/api/events/${encodeURIComponent(eventId)}`, { auth: 'optional' });

// ---- bookings (attendee)
export const createBooking = ({ eventId, tierId, quantity }) => request('POST', '/api/bookings', { body: { eventId, tierId, quantity } });
export const pay = (reference, { decline = false } = {}) => request('POST', `/api/bookings/${encodeURIComponent(reference)}/pay`, { body: { decline } });
export const cancelBooking = (reference) => request('POST', `/api/bookings/${encodeURIComponent(reference)}/cancel`);
export const getTicketCode = async (reference) => (await request('GET', `/api/bookings/${encodeURIComponent(reference)}/ticket-code`)).code;
export const listMyBookings = async () => (await request('GET', '/api/bookings')).bookings;

// ---- events (organizer)
export const listMyEvents = async () => (await request('GET', '/api/my/events')).events;
export const createEvent = ({ title, city, venue, startsAt }) => request('POST', '/api/events', { body: { title, city, venue, startsAt } });
export const addTier = (eventId, { name, priceCents, capacity }) => request('POST', `/api/events/${encodeURIComponent(eventId)}/tiers`, { body: { name, priceCents, capacity } });
export const publishEvent = (eventId) => request('POST', `/api/events/${encodeURIComponent(eventId)}/publish`);

// ---- Build 8: refunds and the waitlist
// What would I get back if I cancelled this booking now?  ->  { paid, percent, refundCents }
export const previewRefund = (reference) => request('GET', `/api/bookings/${encodeURIComponent(reference)}/refund-preview`);
export const joinWaitlist = ({ eventId, tierId, quantity = 1 }) => request('POST', '/api/waitlist', { body: { eventId, tierId, quantity } });
export const listMyWaitlist = async () => (await request('GET', '/api/waitlist/mine')).entries;
// Takes a waitlist offer. The answer is a new unpaid booking.
export const acceptOffer = (entryId) => request('POST', `/api/waitlist/${encodeURIComponent(entryId)}/accept`);
