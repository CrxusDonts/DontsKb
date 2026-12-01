import { useSyncExternalStore } from 'react';
import { getPlatform } from '../../platform/runtime';
import { authSession } from './auth-client';
import { readSession } from './auth-storage';

function currentUser() {
  if (authSession.sessionBoundary() === null) return undefined;
  const platform = getPlatform();
  const session = readSession(platform.storage, new URL(platform.apiOrigin).origin);
  return session && Date.parse(session.expiresAt) > Date.now() ? session.user : undefined;
}

/** 用公开用户 ID 隔离界面缓存；受保护的写入仍由服务端校验。 */
export function useAccountId(): string | undefined {
  return useSyncExternalStore(authSession.subscribe, () => currentUser()?.id);
}

export function useAccountUsername(): string | undefined {
  return useSyncExternalStore(authSession.subscribe, () => currentUser()?.username);
}
