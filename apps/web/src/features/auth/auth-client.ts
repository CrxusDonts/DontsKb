import { createAuthSession } from './auth-session';
import { refreshStorageKey } from './auth-storage';
import { createAuthenticatedFetch } from './authenticated-fetch';

const apiOrigin = window.location.origin;
const transport: typeof fetch = (input, init) => globalThis.fetch(input, init);

export const authSession = createAuthSession({
  apiOrigin,
  fetch: transport,
  now: Date.now,
  storage: {
    getItem: key => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: key => window.localStorage.removeItem(key),
  },
  lock:
    navigator.locks === undefined
      ? undefined
      : async (run, scope) =>
          await navigator.locks.request(scope === 'storage' ? `${refreshStorageKey}:storage` : refreshStorageKey, run),
});

window.addEventListener('storage', event => {
  if (event.storageArea === window.localStorage && (event.key === refreshStorageKey || event.key === null)) {
    authSession.handleStorageChange();
  }
});

export const authenticatedFetch: typeof fetch = createAuthenticatedFetch({
  session: authSession,
  fetch: transport,
  apiOrigin,
});
export const loginPageAuth = { signIn: authSession.signIn };
export const hasAuthenticatedSession = authSession.hasSession;
