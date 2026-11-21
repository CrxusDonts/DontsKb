import { backendData, createBackendClient } from '@dontskb/api-client';
import { type AuthStorage, readSession, type SessionCredential, sessionStorageKey } from './auth-storage';

export type AuthEvent = 'signed-in' | 'signed-out';
export type AuthLock = <T>(run: () => Promise<T>, scope?: 'session' | 'storage') => Promise<T>;
export interface AuthDependencies {
  storage: AuthStorage;
  /** Persist the new protocol record durably before publishing synchronous state. */
  persistSession?: (value: string | null) => Promise<void>;
  fetch: typeof fetch;
  now: () => number;
  apiOrigin: string;
  lock: AuthLock | undefined;
}
export interface LogoutResult {
  remoteRevoked: boolean;
}
export type AuthSession = ReturnType<typeof createAuthSession>;
const unsupportedLocksMessage = '当前浏览器无法安全协调登录状态，请使用新版浏览器并通过 HTTPS 或 localhost 访问。';

export function createAuthSession(deps: AuthDependencies) {
  const origin = new URL(deps.apiOrigin).origin;
  const key = sessionStorageKey(origin);
  const read = () => readSession(deps.storage, origin);
  const api = createBackendClient(origin, (input, init) =>
    deps.fetch(input, {
      ...init,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    }),
  );
  let observedBoundary = read()?.sessionId ?? null;
  let ownedCredential = read();
  let ownedBoundary = observedBoundary;
  let generation = 0;
  let blocked = false;
  const listeners = new Set<(event: AuthEvent) => void>();
  const emit = (event: AuthEvent) => {
    for (const listener of listeners) listener(event);
  };
  const locked = <T>(run: () => Promise<T>, scope: 'session' | 'storage' = 'storage'): Promise<T> =>
    deps.lock === undefined ? Promise.reject(new Error(unsupportedLocksMessage)) : deps.lock(run, scope);
  const clearMemory = () => {
    generation++;
    emit('signed-out');
  };
  const synchronize = () => {
    const next = read()?.sessionId ?? null;
    if (next === observedBoundary) return;
    observedBoundary = next;
    blocked = next !== null;
    clearMemory();
  };
  const write = async <T>(value: string | null, publish: () => T) => {
    await deps.persistSession?.(value);
    if (value === null) deps.storage.removeItem(key);
    else deps.storage.setItem(key, value);
    return publish();
  };
  const revoke = async (token: string) => {
    try {
      const result = await api.POST('/api/v1/auth/logout', { headers: { Authorization: `Bearer ${token}` } });
      if (result.response.status === 401) return true;
      return backendData(result) === null;
    } catch {
      return false;
    }
  };
  const rejectToken = async (token: string) => {
    synchronize();
    const current = read();
    if (current?.token !== token || current.sessionId !== ownedBoundary) return;
    blocked = true;
    clearMemory();
    await locked(async () => {
      if (read()?.token !== token || read()?.sessionId !== current.sessionId) return;
      await write(null, () => {
        observedBoundary = null;
      });
    });
  };
  const getAccessToken = async (): Promise<string | null> => {
    synchronize();
    if (blocked) return null;
    const current = read();
    if (current === null) return null;
    if (Date.parse(current.expiresAt) <= deps.now()) {
      await rejectToken(current.token);
      return null;
    }
    return current.token;
  };
  const extendExpiry = async (token: string, nextExpiresAt: string): Promise<void> => {
    const parsedNext = Date.parse(nextExpiresAt);
    if (!Number.isFinite(parsedNext) || parsedNext <= deps.now()) return;
    synchronize();
    if (blocked || deps.lock === undefined) return;
    const current = read();
    if (
      current === null ||
      current.token !== token ||
      current.sessionId !== ownedBoundary ||
      parsedNext <= Date.parse(current.expiresAt)
    ) {
      return;
    }
    await locked(async () => {
      const latest = read();
      if (
        latest === null ||
        latest.token !== token ||
        latest.sessionId !== ownedBoundary ||
        parsedNext <= Date.parse(latest.expiresAt)
      ) {
        return;
      }
      const updated: SessionCredential = { ...latest, expiresAt: nextExpiresAt };
      await write(JSON.stringify(updated), () => {
        ownedCredential = updated;
      });
    });
  };
  return {
    getAccessToken,
    rejectToken,
    extendExpiry,
    createSessionGuard() {
      synchronize();
      const epoch = generation;
      return () => {
        synchronize();
        return !blocked && epoch === generation;
      };
    },
    sessionBoundary() {
      synchronize();
      return blocked ? null : observedBoundary;
    },
    async hasSession() {
      return (await getAccessToken()) !== null;
    },
    async signIn(username: string, password: string): Promise<{ error: string | null }> {
      if (deps.lock === undefined) return { error: unsupportedLocksMessage };
      const epoch = ++generation;
      const previous = await locked(async () => read()?.sessionId ?? null);
      const result = await api.POST('/api/v1/auth/login', { body: { username, password } });
      if (!result.response.ok)
        return {
          error:
            result.response.status === 401
              ? '用户名或密码不正确。'
              : result.response.status === 429
                ? '登录尝试过于频繁，请稍后重试。'
                : '无法登录，请重试。',
        };
      const pair = backendData(result);
      if (
        typeof pair?.token !== 'string' ||
        !pair.token ||
        pair.tokenType !== 'Bearer' ||
        typeof pair.expiresAt !== 'string' ||
        !Number.isFinite(Date.parse(pair.expiresAt)) ||
        Date.parse(pair.expiresAt) <= deps.now() ||
        typeof pair.user?.id !== 'string' ||
        !pair.user.id ||
        typeof pair.user.username !== 'string' ||
        !pair.user.username
      )
        throw new Error('登录响应无效，请重试。');
      const credential: SessionCredential = {
        protocol: 'opaque-bearer-v1',
        origin,
        token: pair.token,
        expiresAt: pair.expiresAt,
        user: { id: pair.user.id, username: pair.user.username },
        sessionId: crypto.randomUUID(),
      };
      let accepted = false;
      try {
        accepted = await locked(async () => {
          if (epoch !== generation || (read()?.sessionId ?? null) !== previous) return false;
          return write(JSON.stringify(credential), () => {
            ownedCredential = credential;
            ownedBoundary = credential.sessionId;
            if (epoch !== generation) return false;
            generation++;
            // Publish account replacement only after durable storage succeeds.
            emit('signed-out');
            observedBoundary = credential.sessionId;
            blocked = false;
            emit('signed-in');
            return true;
          });
        });
      } finally {
        if (!accepted) void revoke(pair.token);
      }
      return { error: accepted ? null : '登录已取消，请重试。' };
    },
    async logout(): Promise<LogoutResult> {
      synchronize();
      blocked = true;
      clearMemory();
      const credential = await locked(async () => {
        const current = read();
        // An old tab may not revoke or remove the login accepted by another tab.
        if (current !== null && current.sessionId !== ownedBoundary) return ownedCredential;
        return write(null, () => {
          observedBoundary = null;
          return current ?? ownedCredential;
        });
      });
      return { remoteRevoked: credential === null || (await revoke(credential.token)) };
    },
    handleStorageChange: synchronize,
    subscribe(listener: (event: AuthEvent) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
