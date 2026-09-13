import type { components } from '@dontskb/api-client';
import { SdkError, httpError } from './errors.js';
export type Identity = components['schemas']['CurrentIdentityDto'];
type TokenPair = components['schemas']['TokenPairDto'];
export type SessionRecord =
  | {
      version: 1;
      /** Canonical API base URL including its path, despite the historical field name. */
      origin: string;
      state: 'active';
      identity: Identity;
      refreshToken: string;
      refreshExpiresAt: string;
    }
  | { version: 1; origin: string; state: 'recovery_required' };
/** Optional volatile cache. Implementations must never persist access tokens to disk/local storage. */
export type SessionAccessRecord = { token: string; until: number; refreshToken: string };
/** All instances sharing credentials must share the same exclusive lock, including across
 * processes when applicable. Session record writes must be atomic and durable and never
 * include access tokens or passwords. Optional access methods must use volatile storage.
 * Scope one store to one API base URL/account. A pending write keeps its lock until it
 * settles, even if its caller times out; late writes cannot activate local state. */
export interface SessionStore {
  readAccess?(): Promise<SessionAccessRecord | null>;
  writeAccess?(record: SessionAccessRecord): Promise<void>;
  clearAccess?(): Promise<void>;
  read(): Promise<SessionRecord | null>;
  write(record: SessionRecord): Promise<void>;
  clear(): Promise<void>;
  withExclusiveLock<T>(action: () => Promise<T>): Promise<T>;
}
function memoryStore(): SessionStore {
  let value: SessionRecord | null = null;
  let tail = Promise.resolve();
  return {
    async read() {
      return value;
    },
    async write(record) {
      value = record;
    },
    async clear() {
      value = null;
    },
    withExclusiveLock(action) {
      const result = tail.then(action);
      tail = result.then(
        () => {},
        () => {},
      );
      return result;
    },
  };
}
const aborted = () => new SdkError('abort', 'Request canceled.');
function assertSignal(signal: AbortSignal) {
  if (signal.aborted) throw aborted();
}
function wait<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  // Observe rejection even when the operation was already started with an aborted signal.
  if (signal.aborted) {
    void promise.catch(() => {});
    return Promise.reject(aborted());
  }
  return new Promise((resolve, reject) => {
    const cancel = () => reject(aborted());
    signal.addEventListener('abort', cancel, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
  });
}
function parseIdentity(value: unknown): Identity {
  const identity = value as Partial<Identity> | null;
  if (
    !identity ||
    typeof identity.userId !== 'string' ||
    !identity.userId ||
    typeof identity.workspaceId !== 'string' ||
    !identity.workspaceId
  ) {
    throw new SdkError('session_recovery_required', 'Session identity could not be verified.');
  }
  return { userId: identity.userId, workspaceId: identity.workspaceId };
}
function sameIdentity(a: Identity, b: Identity) {
  return a.userId === b.userId && a.workspaceId === b.workspaceId;
}
export class SessionManager {
  private readonly store: SessionStore;
  private access: { token: string; until: number } | null = null;
  private current: Identity | null = null;
  // Keep ownership through recovery so a later logout cannot revoke another account.
  private ownershipIdentity: Identity | null = null;
  private generation = 0;
  private controller = new AbortController();
  private refreshing: Promise<string> | null = null;
  private recovery = false;
  private readonly origin: string;
  constructor(
    private readonly baseUrl: string,
    private readonly fetcher: typeof globalThis.fetch,
    private readonly options: { timeoutMs: number; store?: SessionStore },
  ) {
    const url = new URL(baseUrl);
    this.origin = `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
    this.store = options.store ?? memoryStore();
  }
  private async bounded<T>(
    action: (signal: AbortSignal) => Promise<T>,
    caller?: AbortSignal,
    sessionSignal?: AbortSignal,
  ): Promise<T> {
    const timeout = AbortSignal.timeout(this.options.timeoutMs);
    const signal = AbortSignal.any([timeout, ...(caller ? [caller] : []), ...(sessionSignal ? [sessionSignal] : [])]);
    try {
      assertSignal(signal);
      return await wait(action(signal), signal);
    } catch (error) {
      if (timeout.aborted) throw new SdkError('timeout', 'Authentication operation timed out.');
      if (signal.aborted) throw aborted();
      throw error;
    }
  }
  private async exclusive<T>(action: () => Promise<T>, signal: AbortSignal): Promise<T> {
    try {
      // Do not race individual storage writes: that would release the lock while they run.
      return await this.store.withExclusiveLock(async () => {
        assertSignal(signal);
        return action();
      });
    } catch (error) {
      if (error instanceof SdkError) throw error;
      this.recovery = true;
      throw new SdkError('session_recovery_required', 'Session store operation failed.');
    }
  }
  get signal(): AbortSignal {
    return this.controller.signal;
  }
  identity(): Identity | null {
    return this.current ? { ...this.current } : null;
  }
  /** Best-known identity without a network round-trip: the in-memory identity, or the
   * identity recorded in the persisted session. Returns null when no usable session
   * exists for this origin; server-side checks still apply on authenticated requests. */
  async storedIdentity(): Promise<Identity | null> {
    if (this.current) return { ...this.current };
    if (this.recovery || this.signal.aborted) return null;
    let record: SessionRecord | null;
    try {
      record = await this.store.read();
    } catch {
      return null;
    }
    if (!record || record.state !== 'active' || record.origin !== this.origin) return null;
    return parseIdentity(record.identity);
  }
  private assertGeneration(generation: number, signal: AbortSignal) {
    assertSignal(signal);
    if (generation !== this.generation || this.signal.aborted) throw aborted();
  }
  private async request(path: string, init: RequestInit, signal: AbortSignal): Promise<unknown> {
    try {
      assertSignal(signal);
      const response = await wait(
        this.fetcher(`${this.origin}/api/v1/auth/${path}`, { ...init, credentials: 'omit', redirect: 'error', signal }),
        signal,
      );
      const data =
        response.status === 204
          ? null
          : await wait(
              response.json().catch(() => null),
              signal,
            );
      if (!response.ok) throw httpError(response.status, data);
      return data;
    } catch (error) {
      if (signal.aborted) throw aborted();
      if (error instanceof SdkError) throw error;
      throw new SdkError('transport', 'Authentication request failed.');
    }
  }
  private parsePair(value: unknown): TokenPair {
    const pair = value as Partial<TokenPair> | null;
    if (
      !pair ||
      typeof pair.accessToken !== 'string' ||
      !pair.accessToken ||
      typeof pair.refreshToken !== 'string' ||
      !pair.refreshToken ||
      typeof pair.expiresIn !== 'number' ||
      !Number.isFinite(pair.expiresIn) ||
      pair.expiresIn <= 0 ||
      typeof pair.refreshExpiresAt !== 'string' ||
      !Number.isFinite(Date.parse(pair.refreshExpiresAt))
    ) {
      throw new SdkError('session_recovery_required', 'Authentication response could not be used.');
    }
    return pair as TokenPair;
  }
  private async persist(pair: TokenPair, identity: Identity, generation: number, signal: AbortSignal) {
    this.assertGeneration(generation, signal);
    try {
      await this.store.write({
        version: 1,
        origin: this.origin,
        state: 'active',
        identity: { ...identity },
        refreshToken: pair.refreshToken,
        refreshExpiresAt: pair.refreshExpiresAt,
      });
    } catch {
      this.recovery = true;
      throw new SdkError('session_recovery_required', 'Session persistence failed; sign in again.');
    }
    this.assertGeneration(generation, signal);
    this.access = { token: pair.accessToken, until: Date.now() + pair.expiresIn * 1000 - 30000 };
    await this.store.writeAccess?.({ ...this.access, refreshToken: pair.refreshToken });
    this.assertGeneration(generation, signal);
    this.current = { ...identity };
    this.ownershipIdentity = { ...identity };
  }
  async login(input: components['schemas']['LoginDto'], options?: { signal?: AbortSignal }): Promise<Identity> {
    const generation = ++this.generation;
    this.controller.abort();
    this.controller = new AbortController();
    this.access = null;
    this.current = null;
    this.refreshing = null;
    try {
      return await this.bounded(
        signal =>
          this.exclusive(async () => {
            this.assertGeneration(generation, signal);
            const existing = await this.store.read();
            this.assertGeneration(generation, signal);
            if (existing && existing.origin !== this.origin)
              throw new SdkError('session_required', 'Session store belongs to another API.');
            const pair = this.parsePair(
              await this.request(
                'login',
                { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) },
                signal,
              ),
            );
            const identity = parseIdentity(
              await this.request('me', { headers: { Authorization: `Bearer ${pair.accessToken}` } }, signal),
            );
            await this.persist(pair, identity, generation, signal);
            this.recovery = false;
            return { ...identity };
          }, signal),
        options?.signal,
        this.signal,
      );
    } catch (error) {
      if (generation === this.generation) {
        this.access = null;
        this.current = null;
        this.recovery = true;
      }
      throw error;
    }
  }
  /** Installs a token pair obtained outside this session (for example through device
   * authorization). The identity is verified before anything is persisted. */
  async adopt(input: components['schemas']['TokenPairDto'], options?: { signal?: AbortSignal }): Promise<Identity> {
    const pair = this.parsePair(input);
    const generation = ++this.generation;
    this.controller.abort();
    this.controller = new AbortController();
    this.access = null;
    this.current = null;
    this.refreshing = null;
    try {
      return await this.bounded(
        signal =>
          this.exclusive(async () => {
            this.assertGeneration(generation, signal);
            const existing = await this.store.read();
            this.assertGeneration(generation, signal);
            if (existing && existing.origin !== this.origin)
              throw new SdkError('session_required', 'Session store belongs to another API.');
            const identity = parseIdentity(
              await this.request('me', { headers: { Authorization: `Bearer ${pair.accessToken}` } }, signal),
            );
            await this.persist(pair, identity, generation, signal);
            this.recovery = false;
            return { ...identity };
          }, signal),
        options?.signal,
        this.signal,
      );
    } catch (error) {
      if (generation === this.generation) {
        this.access = null;
        this.current = null;
        this.recovery = true;
      }
      throw error;
    }
  }
  async me(options?: { signal?: AbortSignal }): Promise<Identity> {
    const generation = this.generation;
    return this.bounded(
      async signal => {
        let token = await this.getAccessToken(undefined, signal);
        let data: unknown;
        try {
          data = await this.request('me', { headers: { Authorization: `Bearer ${token}` } }, signal);
        } catch (error) {
          if (!(error instanceof SdkError) || error.status !== 401) throw error;
          token = await this.getAccessToken(token, signal);
          data = await this.request('me', { headers: { Authorization: `Bearer ${token}` } }, signal);
        }
        this.assertGeneration(generation, signal);
        const identity = parseIdentity(data);
        if (this.current && !sameIdentity(this.current, identity)) {
          this.current = null;
          this.access = null;
          this.recovery = true;
          throw new SdkError('session_recovery_required', 'Session identity changed; sign in again.');
        }
        this.current = identity;
        return { ...identity };
      },
      options?.signal,
      this.signal,
    );
  }
  async getAccessToken(rejectedToken?: string, signal?: AbortSignal): Promise<string> {
    if (signal?.aborted || this.signal.aborted) throw aborted();
    if (this.recovery) throw new SdkError('session_recovery_required', 'Session recovery requires signing in again.');
    if (this.access && this.access.until > Date.now() && this.access.token !== rejectedToken) return this.access.token;
    if (!this.refreshing) {
      const generation = this.generation;
      const operation = this.bounded(
        async refreshSignal =>
          this.exclusive(async () => {
            this.assertGeneration(generation, refreshSignal);
            const record = await this.store.read();
            this.assertGeneration(generation, refreshSignal);
            if (!record || record.origin !== this.origin)
              throw new SdkError('session_required', 'Sign in before making requests.');
            if (record.state === 'recovery_required') {
              this.recovery = true;
              throw new SdkError('session_recovery_required', 'Session recovery requires signing in again.');
            }
            const identity = parseIdentity(record.identity);
            if (this.current && !sameIdentity(this.current, identity)) {
              this.access = null;
              this.current = null;
              this.recovery = true;
              throw new SdkError('session_recovery_required', 'Shared session identity changed; sign in again.');
            }
            if (
              !Number.isFinite(Date.parse(record.refreshExpiresAt)) ||
              Date.parse(record.refreshExpiresAt) <= Date.now()
            )
              throw new SdkError('session_required', 'Session expired; sign in again.');
            const cached = await this.store.readAccess?.();
            this.assertGeneration(generation, refreshSignal);
            if (
              cached &&
              cached.refreshToken === record.refreshToken &&
              cached.until > Date.now() &&
              cached.token !== rejectedToken
            ) {
              this.access = { token: cached.token, until: cached.until };
              this.current = identity;
              this.ownershipIdentity = identity;
              return cached.token;
            }
            try {
              await this.store.clearAccess?.();
              await this.store.write({ version: 1, origin: this.origin, state: 'recovery_required' });
              this.assertGeneration(generation, refreshSignal);
              const pair = this.parsePair(
                await this.request(
                  'refresh',
                  { method: 'POST', headers: { Authorization: `Bearer ${record.refreshToken}` } },
                  refreshSignal,
                ),
              );
              await this.persist(pair, identity, generation, refreshSignal);
              return pair.accessToken;
            } catch (error) {
              if (generation !== this.generation) throw aborted();
              this.access = null;
              this.current = null;
              this.recovery = true;
              if (refreshSignal.aborted) throw error;
              throw new SdkError('session_recovery_required', 'Refresh could not be completed; sign in again.');
            }
          }, refreshSignal),
        undefined,
        this.signal,
      ).catch(error => {
        if (generation === this.generation && error instanceof SdkError && error.kind === 'timeout') {
          this.access = null;
          this.current = null;
          this.recovery = true;
        }
        throw error;
      });
      this.refreshing = operation;
      void operation
        .finally(() => {
          if (this.refreshing === operation) this.refreshing = null;
        })
        .catch(() => {});
    }
    return wait(this.refreshing, signal);
  }
  async logout(): Promise<void> {
    const identity = this.ownershipIdentity;
    ++this.generation;
    this.controller.abort();
    this.access = null;
    this.current = null;
    this.refreshing = null;
    this.recovery = false;
    await this.bounded(signal =>
      this.exclusive(async () => {
        const record = await this.store.read();
        assertSignal(signal);
        if (record && record.origin !== this.origin)
          throw new SdkError('session_required', 'Session store belongs to another API.');
        if (record?.state === 'active' && identity && !sameIdentity(identity, parseIdentity(record.identity))) {
          throw new SdkError(
            'session_required',
            'Shared session identity changed; only the local session was signed out.',
          );
        }
        await this.store.clearAccess?.();
        await this.store.clear();
        assertSignal(signal);
        if (record?.state === 'active')
          await this.request(
            'logout',
            { method: 'POST', headers: { Authorization: `Bearer ${record.refreshToken}` } },
            signal,
          );
      }, signal),
    );
  }
}
