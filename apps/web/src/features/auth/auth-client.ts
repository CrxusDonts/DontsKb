import { createPlatformAuthLock } from '../../platform/auth-lock';
import { getPlatform } from '../../platform/runtime';
import { createAuthSession } from './auth-session';
import { refreshStorageKey } from './auth-storage';
import { createAuthenticatedFetch } from './authenticated-fetch';

const platform = getPlatform();
const { apiOrigin, fetch: transport, storage, persistRefresh } = platform;

export const authSession = createAuthSession({
  apiOrigin,
  fetch: transport,
  now: Date.now,
  storage,
  ...(persistRefresh === undefined ? {} : { persistRefresh }),
  lock: createPlatformAuthLock(platform.kind, navigator.locks),
});

if (platform.kind === 'web')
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
