// Headers added to EVERY response (Build 9).
// They tell the browser what the page may and may not do.

// Scripts may only come from our own files, so a script injected into a page cannot run.
// style-src keeps 'unsafe-inline' because nav.js and login.html set a few small styles.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff', // never guess a file's type
  'Referrer-Policy': 'no-referrer', // do not tell other sites which page we came from
  'X-Frame-Options': 'DENY', // our pages cannot be shown inside someone else's page
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()', // the camera is only for the check-in page
});

// Call this once at the start of every request.
export function setSecurityHeaders(res) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
}
