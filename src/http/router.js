import { DomainError } from '../domain/errors.js';

// A tiny router: method + path, with :params (for example /api/events/:id).

function splitPath(path) {
  return path.split('/').filter((part) => part !== '');
}

export class Router {
  #routes = [];

  add(method, pattern, handler) {
    if (typeof pattern !== 'string' || !pattern.startsWith('/')) {
      throw new TypeError('A route pattern must start with "/"');
    }
    if (typeof handler !== 'function') {
      throw new TypeError('A route handler must be a function');
    }
    this.#routes.push({ method: method.toUpperCase(), parts: splitPath(pattern), handler });
  }

  get(pattern, handler) { this.add('GET', pattern, handler); }

  post(pattern, handler) { this.add('POST', pattern, handler); }

  // Returns { handler, params } when a route matches.
  // Returns { methodNotAllowed: true } when the path exists but not for this method.
  // Returns null when no route has this path.
  match(method, path) {
    const wanted = splitPath(path);
    let pathMatched = false;
    for (const route of this.#routes) {
      const params = matchParts(route.parts, wanted);
      if (params === null) continue;
      pathMatched = true;
      if (route.method === method.toUpperCase()) return { handler: route.handler, params };
    }
    return pathMatched ? { methodNotAllowed: true } : null;
  }
}

function matchParts(patternParts, actualParts) {
  if (patternParts.length !== actualParts.length) return null;
  const params = {};
  for (let i = 0; i < patternParts.length; i += 1) {
    const expected = patternParts[i];
    const actual = actualParts[i];
    if (expected.startsWith(':')) {
      try {
        params[expected.slice(1)] = decodeURIComponent(actual);
      } catch {
        throw new DomainError('The URL contains a bad % sequence', 'BAD_REQUEST');
      }
    } else if (expected !== actual) {
      return null;
    }
  }
  return params;
}
