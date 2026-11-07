import { useSyncExternalStore } from 'react';
import { getPlatform } from '../../platform/runtime';
import { authSession } from './auth-client';
import { readSession } from './auth-storage';

/** Login's public User.id scopes UI caches; protected writes still resolve and verify the actor on the server. */
export function useAccountId(): string | undefined {
  return useSyncExternalStore(authSession.subscribe, () => {
    if (authSession.sessionBoundary() === null) return undefined;
    const platform = getPlatform();
    const session = readSession(platform.storage, new URL(platform.apiOrigin).origin);
    return session && Date.parse(session.expiresAt) > Date.now() ? session.user.id : undefined;
  });
}
