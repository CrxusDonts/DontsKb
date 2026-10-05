import { createApiClient } from '@dontskb/api-client';
import { getPlatform } from '../../platform/runtime';
import { authenticatedFetch, authSession } from '../auth/auth-client';

/** Resolve identity through the public API; credentials are never used as storage keys. */
export async function getHtmlDraftAccount(signal?: AbortSignal): Promise<string> {
  const current = authSession.createSessionGuard();
  const api = createApiClient(getPlatform().apiOrigin, authenticatedFetch);
  const { data, error } = await api.GET('/api/v1/auth/me', signal ? { signal } : {});
  if (!current()) throw new Error('账号会话已改变，请重新打开 HTML 窗口。');
  if (error || !data?.userId) throw new Error('无法确认草稿所属账号，请稍后重试。');
  return data.userId;
}
