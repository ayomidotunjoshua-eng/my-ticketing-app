// The door guards. They read WHO is asking from the signed token,
// and WHAT they are allowed to do from their role. The page is never trusted.

import { DomainError } from '../domain/errors.js';

export function createGuards({ authService }) {
  return {
    // Returns the logged-in user { id, email, role }, or throws UNAUTHENTICATED.
    async requireUser(headers) {
      const header = headers.authorization;
      if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
        throw new DomainError('Login required', 'UNAUTHENTICATED');
      }
      return authService.authenticate(header.slice('Bearer '.length).trim());
    },

    // Throws FORBIDDEN unless the user has one of the allowed roles.
    requireRole(user, ...roles) {
      if (!roles.includes(user.role)) {
        throw new DomainError(`This needs the ${roles.join(' or ')} role`, 'FORBIDDEN');
      }
      return user;
    },
  };
}
