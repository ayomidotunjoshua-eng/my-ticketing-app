// Remembers who is logged in, in the browser's localStorage.
// It stores the signed token and the user's public details. Never a password.
// Every storage call is wrapped in try/catch, because storage can be blocked or full.

const KEY = 'ticketing.session';

function browserStorage() {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

// `storage` can be a fake in tests. In the browser it is localStorage.
export function createSession(storage = browserStorage()) {
  function read() {
    try {
      const saved = JSON.parse(storage?.getItem(KEY) ?? 'null');
      if (saved && typeof saved.token === 'string' && saved.user && typeof saved.user.role === 'string') return saved;
    } catch {
      // unreadable data counts as "not logged in"
    }
    return null;
  }

  return {
    save({ token, user }) {
      try {
        storage?.setItem(KEY, JSON.stringify({ token, user }));
      } catch {
        // if storage is blocked the user simply has to log in again next time
      }
    },
    get: read,
    token: () => read()?.token ?? null,
    user: () => read()?.user ?? null,
    isLoggedIn: () => read() !== null,
    clear() {
      try {
        storage?.removeItem(KEY);
      } catch {
        // nothing to do
      }
    },
    // The header every protected request needs: Authorization: Bearer <token>
    authHeader() {
      const token = read()?.token;
      return token ? { Authorization: `Bearer ${token}` } : {};
    },
  };
}

export const session = createSession();
