import { backendData, createBackendClient } from '@dontskb/api-client';
import { getPlatform } from '../../platform/runtime';
import { authenticatedFetch, authSession } from './auth-client';

/** Public account identity only; credentials never become storage keys. */
export async function getCurrentAccount(signal?: AbortSignal) {
  const current = authSession.createSessionGuard();
  const api = createBackendClient(getPlatform().apiOrigin, authenticatedFetch);
  const result = await api.GET('/api/v1/auth/me', signal ? { signal } : {});
  if (!current()) throw new Error('账号会话已改变，请重新打开页面。');
  const user = backendData(result);
  if (!user?.id) throw new Error('无法确认草稿所属账号，请稍后重试。');
  return user;
}

export async function getDraftAccount(signal?: AbortSignal): Promise<string> {
  return (await getCurrentAccount(signal)).id;
}
