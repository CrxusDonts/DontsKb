export type AuthStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export interface SessionUser {
  id: string;
  username: string;
}
export interface SessionCredential {
  protocol: 'opaque-bearer-v1';
  origin: string;
  token: string;
  expiresAt: string;
  user: SessionUser;
  /** Public login boundary, not a credential; changes on every explicit sign-in. */
  sessionId: string;
}
export function sessionStorageKey(apiOrigin: string): string {
  return `dontskb:backend:session:v1:${encodeURIComponent(new URL(apiOrigin).origin)}`;
}
export function readSession(storage: AuthStorage, apiOrigin: string): SessionCredential | null {
  const raw = storage.getItem(sessionStorageKey(apiOrigin));
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const record = value as Partial<SessionCredential>;
    if (
      record.protocol !== 'opaque-bearer-v1' ||
      record.origin !== new URL(apiOrigin).origin ||
      typeof record.token !== 'string' ||
      !record.token ||
      typeof record.expiresAt !== 'string' ||
      !Number.isFinite(Date.parse(record.expiresAt)) ||
      typeof record.sessionId !== 'string' ||
      !record.sessionId ||
      typeof record.user?.id !== 'string' ||
      !record.user.id ||
      typeof record.user.username !== 'string' ||
      !record.user.username
    )
      return null;
    return record as SessionCredential;
  } catch {
    return null;
  }
}
