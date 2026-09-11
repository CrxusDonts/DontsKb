import { type AuthStorage, type RefreshCredential, readRefresh, refreshStorageKey } from './auth-storage';

export type AuthEvent = 'signed-in' | 'signed-out';
export type AuthLock = <T>(run: () => Promise<T>, scope?: 'refresh' | 'storage') => Promise<T>;
export interface AuthDependencies {
  storage: AuthStorage;
  fetch: typeof fetch;
  now: () => number;
  apiOrigin: string;
  lock: AuthLock | undefined;
}
interface TokenPair extends RefreshCredential {
  tokenType: 'Bearer';
  accessToken: string;
  expiresIn: number;
}
export interface LogoutResult {
  remoteRevoked: boolean;
}
export type AuthSession = ReturnType<typeof createAuthSession>;
const unsupportedLocksMessage = '当前浏览器无法安全协调登录状态，请使用新版浏览器并通过 HTTPS 或 localhost 访问。';

function tokenPair(value: unknown): TokenPair {
  const pair = value as Partial<TokenPair> | null;
  if (
    pair === null ||
    typeof pair !== 'object' ||
    pair.tokenType !== 'Bearer' ||
    typeof pair.accessToken !== 'string' ||
    !pair.accessToken ||
    typeof pair.expiresIn !== 'number' ||
    pair.expiresIn <= 0 ||
    typeof pair.refreshToken !== 'string' ||
    !pair.refreshToken ||
    typeof pair.refreshExpiresAt !== 'string' ||
    !Number.isFinite(Date.parse(pair.refreshExpiresAt))
  ) {
    throw new Error('登录响应无效，请重试。');
  }
  return pair as TokenPair;
}

export function createAuthSession(deps: AuthDependencies) {
  let access: { token: string; expiresAt: number } | null = null;
  let generation = 0;
  let blocked = false;
  let refreshing: Promise<string | null> | undefined;
  const listeners = new Set<(event: AuthEvent) => void>();
  const emit = (event: AuthEvent) => {
    for (const listener of listeners) listener(event);
  };
  const locked = <T>(run: () => Promise<T>, scope: 'refresh' | 'storage' = 'refresh'): Promise<T> => {
    if (deps.lock === undefined) return Promise.reject(new Error(unsupportedLocksMessage));
    return deps.lock(run, scope);
  };
  // Only synchronous storage/memory work belongs in this lock. Acquisition order
  // is refresh -> storage, or storage alone; network requests never hold it.
  const commit = <T>(run: () => T) => locked(async () => run(), 'storage');
  const endpoint = (name: string, init: RequestInit) =>
    deps.fetch(`${deps.apiOrigin}/api/v1/auth/${name}`, {
      ...init,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
  const clearMemory = () => {
    generation++;
    access = null;
    emit('signed-out');
  };
  const accept = (pair: TokenPair) => {
    deps.storage.setItem(
      refreshStorageKey,
      JSON.stringify({ refreshToken: pair.refreshToken, refreshExpiresAt: pair.refreshExpiresAt }),
    );
    access = { token: pair.accessToken, expiresAt: deps.now() + pair.expiresIn * 1000 };
    blocked = false;
    emit('signed-in');
    return pair.accessToken;
  };
  const revoke = async (refreshToken: string): Promise<boolean> => {
    try {
      return (
        (await endpoint('logout', { method: 'POST', headers: { Authorization: `Bearer ${refreshToken}` } })).status ===
        204
      );
    } catch {
      return false;
    }
  };
  const getAccessToken = async (rejectedToken?: string): Promise<string | null> => {
    if (blocked) return null;
    if (readRefresh(deps.storage) === null) {
      if (access !== null) clearMemory();
      return null;
    }
    if (access !== null && access.expiresAt > deps.now() + 30_000 && access.token !== rejectedToken)
      return access.token;
    if (refreshing !== undefined) return refreshing;
    const epoch = generation;
    const pending = locked(async () => {
      if (blocked || epoch !== generation) return null;
      const credential = await commit(() => {
        const stored = readRefresh(deps.storage);
        if (stored !== null && Date.parse(stored.refreshExpiresAt) <= deps.now()) {
          deps.storage.removeItem(refreshStorageKey);
          clearMemory();
          return null;
        }
        return stored;
      });
      if (credential === null || blocked || epoch !== generation) return null;
      const response = await endpoint('refresh', {
        method: 'POST',
        headers: { Authorization: `Bearer ${credential.refreshToken}` },
      });
      if (blocked || epoch !== generation || readRefresh(deps.storage)?.refreshToken !== credential.refreshToken)
        return null;
      if (response.status === 401)
        return commit(() => {
          if (epoch === generation && readRefresh(deps.storage)?.refreshToken === credential.refreshToken) {
            deps.storage.removeItem(refreshStorageKey);
            clearMemory();
          }
          return null;
        });
      if (!response.ok) throw new Error('无法恢复登录状态，请检查网络连接后重试。');
      const pair = tokenPair(await response.json());
      return commit(() => {
        if (blocked || epoch !== generation || readRefresh(deps.storage)?.refreshToken !== credential.refreshToken)
          return null;
        return accept(pair);
      });
    });
    refreshing = pending;
    try {
      return await pending;
    } finally {
      if (refreshing === pending) refreshing = undefined;
    }
  };
  return {
    getAccessToken,
    async hasSession() {
      return (await getAccessToken()) !== null;
    },
    async signIn(email: string, password: string): Promise<{ error: string | null }> {
      if (deps.lock === undefined) return { error: unsupportedLocksMessage };
      const epoch = ++generation;
      return locked(async () => {
        if (epoch !== generation) return { error: '登录已取消，请重试。' };
        const previousCredential = await commit(() => readRefresh(deps.storage)?.refreshToken);
        if (epoch !== generation) return { error: '登录已取消，请重试。' };
        const response = await endpoint('login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        if (!response.ok)
          return {
            error:
              response.status === 401
                ? '邮箱或密码不正确。'
                : response.status === 429
                  ? '登录尝试过于频繁，请稍后重试。'
                  : '无法登录，请重试。',
          };
        const pair = tokenPair(await response.json());
        const accepted = await commit(() => {
          if (epoch !== generation || readRefresh(deps.storage)?.refreshToken !== previousCredential) return false;
          accept(pair);
          return true;
        });
        if (!accepted) {
          void revoke(pair.refreshToken);
          return { error: '登录已取消，请重试。' };
        }
        return { error: null };
      });
    },
    async logout(): Promise<LogoutResult> {
      blocked = true;
      clearMemory();
      // Fence private requests immediately, then atomically remove the credential
      // without acquiring the network-held refresh lock.
      const credential = await commit(() => {
        const stored = readRefresh(deps.storage);
        deps.storage.removeItem(refreshStorageKey);
        return stored;
      });
      return { remoteRevoked: credential === null || (await revoke(credential.refreshToken)) };
    },
    handleStorageChange() {
      if (readRefresh(deps.storage) === null) {
        blocked = false;
        clearMemory();
      }
    },
    subscribe(listener: (event: AuthEvent) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
