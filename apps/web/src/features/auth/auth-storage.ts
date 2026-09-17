export const refreshStorageKey = 'dontskb:auth:refresh:v1';

export interface RefreshCredential {
  /** Stable across refresh rotation; replaced by every explicit login. */
  sessionId?: string;
  refreshToken: string;
  refreshExpiresAt: string;
}

export type AuthStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function readRefresh(storage: AuthStorage): RefreshCredential | null {
  const raw = storage.getItem(refreshStorageKey);
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (
      typeof value === 'object' &&
      value !== null &&
      'refreshToken' in value &&
      typeof value.refreshToken === 'string' &&
      value.refreshToken.length > 0 &&
      'refreshExpiresAt' in value &&
      typeof value.refreshExpiresAt === 'string' &&
      Number.isFinite(Date.parse(value.refreshExpiresAt))
    ) {
      return {
        refreshToken: value.refreshToken,
        refreshExpiresAt: value.refreshExpiresAt,
        ...('sessionId' in value && typeof value.sessionId === 'string' && value.sessionId
          ? { sessionId: value.sessionId }
          : {}),
      };
    }
  } catch {
    /* An invalid stored credential cannot restore a session. */
  }
  return null;
}
