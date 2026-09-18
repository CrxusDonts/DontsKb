import { type AuthStorage, type RefreshCredential, readRefresh, refreshStorageKey } from './auth-storage';

export type AuthEvent = 'signed-in' | 'signed-out';
export type AuthLock = <T>(run: () => Promise<T>, scope?: 'refresh' | 'storage') => Promise<T>;
export interface AuthDependencies {
  storage: AuthStorage;
  /** Persist serialized refresh credentials before publishing them to synchronous storage. */
  persistRefresh?: (value: string | null) => Promise<void>;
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
  const boundary = (credential: RefreshCredential | null) => credential?.sessionId ?? credential?.refreshToken ?? null;
  const initialCredential = readRefresh(deps.storage);
  const legacyToken = initialCredential?.sessionId === undefined ? initialCredential?.refreshToken : undefined;
  let observedBoundary = boundary(initialCredential);
  let legacyBoundary: string | undefined;
  let preparingLegacy: Promise<void> | undefined;
  const prepareLegacyBoundary = () => {
    if (legacyToken === undefined || observedBoundary !== legacyToken) return Promise.resolve();
    // Two new tabs observing the same legacy credential can recognize its
    // migration even if the first storage notification arrives after rotation.
    // Store only its one-way digest, never the old credential itself.
    preparingLegacy ??= crypto.subtle.digest('SHA-256', new TextEncoder().encode(legacyToken)).then(bytes => {
      legacyBoundary = `legacy:${Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')}`;
    });
    return preparingLegacy;
  };
  const sameCredential = (left: RefreshCredential | null, right: RefreshCredential | null) =>
    left?.refreshToken === right?.refreshToken && boundary(left) === boundary(right);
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
  // Persist and publish credentials under one storage lock. Acquisition order
  // is refresh -> storage, or storage alone; HTTP requests never hold it.
  const commit = <T>(run: () => T | Promise<T>) => locked(async () => run(), 'storage');
  const writeRefresh = async <T>(value: string | null, publish: () => T): Promise<T> => {
    if (deps.persistRefresh !== undefined) await deps.persistRefresh(value);
    if (value === null) deps.storage.removeItem(refreshStorageKey);
    else deps.storage.setItem(refreshStorageKey, value);
    // Storage and session boundaries must become visible in the same JS turn.
    return publish();
  };
  const serializePair = (pair: TokenPair, sessionId: string) =>
    JSON.stringify({ refreshToken: pair.refreshToken, refreshExpiresAt: pair.refreshExpiresAt, sessionId });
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
    refreshing = undefined;
    emit('signed-out');
  };
  const synchronizeBoundary = () => {
    const next = boundary(readRefresh(deps.storage));
    if (next === observedBoundary) return;
    if (legacyToken !== undefined && observedBoundary === legacyToken && next !== null) {
      // No private access has been issued while this proof is pending.
      if (legacyBoundary === undefined) return;
      if (next === legacyBoundary) {
        observedBoundary = next;
        return;
      }
    }
    observedBoundary = next;
    // An old page must never silently adopt another login. A reload or explicit
    // login starts a fresh boundary; rotation within this login remains seamless.
    blocked = next !== null;
    clearMemory();
  };
  const accept = (pair: TokenPair, sessionId: string) => {
    observedBoundary = sessionId;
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
    const requestedGeneration = generation;
    await prepareLegacyBoundary();
    if (requestedGeneration !== generation) return null;
    synchronizeBoundary();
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
      const credential = await commit(async () => {
        synchronizeBoundary();
        const stored = readRefresh(deps.storage);
        if (stored !== null && Date.parse(stored.refreshExpiresAt) <= deps.now()) {
          return writeRefresh(null, () => {
            if (epoch === generation) clearMemory();
            return null;
          });
        }
        if (stored !== null && stored.sessionId === undefined && !blocked && epoch === generation) {
          if (stored.refreshToken !== legacyToken || legacyBoundary === undefined) return null;
          const migrated = { ...stored, sessionId: legacyBoundary };
          return writeRefresh(JSON.stringify(migrated), () => {
            if (blocked || epoch !== generation) return null;
            observedBoundary = legacyBoundary!;
            return migrated;
          });
        }
        return stored;
      });
      if (credential?.sessionId === undefined || blocked || epoch !== generation) return null;
      const response = await endpoint('refresh', {
        method: 'POST',
        headers: { Authorization: `Bearer ${credential.refreshToken}` },
      });
      if (blocked || epoch !== generation || !sameCredential(readRefresh(deps.storage), credential)) return null;
      if (response.status === 401)
        return commit(async () => {
          if (epoch === generation && sameCredential(readRefresh(deps.storage), credential)) {
            return writeRefresh(null, () => {
              if (epoch === generation) clearMemory();
              return null;
            });
          }
          return null;
        });
      if (!response.ok) throw new Error('无法恢复登录状态，请检查网络连接后重试。');
      const pair = tokenPair(await response.json());
      return commit(async () => {
        if (blocked || epoch !== generation || !sameCredential(readRefresh(deps.storage), credential)) return null;
        return writeRefresh(serializePair(pair, credential.sessionId!), () => {
          if (blocked || epoch !== generation) return null;
          return accept(pair, credential.sessionId!);
        });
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
    createSessionGuard() {
      synchronizeBoundary();
      const epoch = generation;
      return () => {
        synchronizeBoundary();
        return (observedBoundary !== legacyToken || legacyBoundary !== undefined) && !blocked && epoch === generation;
      };
    },
    async hasSession() {
      return (await getAccessToken()) !== null;
    },
    async signIn(email: string, password: string): Promise<{ error: string | null }> {
      if (deps.lock === undefined) return { error: unsupportedLocksMessage };
      const epoch = ++generation;
      return locked(async () => {
        if (epoch !== generation) return { error: '登录已取消，请重试。' };
        const previousCredential = await commit(() => readRefresh(deps.storage));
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
        const accepted = await commit(async () => {
          if (epoch !== generation || !sameCredential(readRefresh(deps.storage), previousCredential)) return false;
          const sessionId = crypto.randomUUID();
          return writeRefresh(serializePair(pair, sessionId), () => {
            // Logout can fence this session while the persistent write is pending.
            // Its queued removal will revoke the newly stored refresh credential.
            if (epoch !== generation) return false;
            clearMemory();
            accept(pair, sessionId);
            return true;
          });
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
      const credential = await commit(async () => {
        const stored = readRefresh(deps.storage);
        return writeRefresh(null, () => stored);
      });
      return { remoteRevoked: credential === null || (await revoke(credential.refreshToken)) };
    },
    handleStorageChange() {
      synchronizeBoundary();
      if (legacyToken !== undefined && legacyBoundary === undefined) {
        void prepareLegacyBoundary().then(synchronizeBoundary, () => {
          if (observedBoundary !== legacyToken) return;
          blocked = true;
          clearMemory();
        });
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
