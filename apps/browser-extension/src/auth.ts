import { type JavaClient, type JavaDeviceGrant, JavaDevicePollError, SdkError } from '@dontskb/sdk/java';
import type { CaptureBinding } from './messages';
import { normalizeServer, serverPermission, verificationUrl } from './server';
import type { ExtensionSessionStore } from './session-store';
import { type ExclusiveLock, type StorageArea, TrustedStorage } from './storage';
export type AuthClient = {
  auth: { device: Pick<JavaClient['auth']['device'], 'start' | 'pollOnce'>; logout(): Promise<void> };
  captures: {
    create(
      input: Parameters<JavaClient['captures']['create']>[0],
    ): Promise<Pick<Awaited<ReturnType<JavaClient['captures']['create']>>, 'id' | 'revision'>>;
  };
};
interface Login {
  id: string;
  grant: JavaDeviceGrant;
  expiresAt: number;
  nextPollAt: number;
  intervalMs: number;
  failures: number;
}
interface AuthState {
  server: string;
  profile: 'default';
  login: Login | null;
  errorCode: string | null;
}
export interface AuthDependencies {
  local: StorageArea;
  store: ExtensionSessionStore;
  lock: ExclusiveLock;
  makeClient(server: string): AuthClient;
  contains(permission: { origins: string[] }): Promise<boolean>;
  schedule(when: number): Promise<void>;
  clear(): Promise<void>;
  open(url: string): Promise<void>;
  now?: () => number;
}
export class ExtensionAuth {
  private storage: TrustedStorage;
  private client: { server: string; value: AuthClient } | null = null;
  private controller = new AbortController();
  private now: () => number;
  constructor(private deps: AuthDependencies) {
    this.storage = new TrustedStorage(deps.local);
    this.now = deps.now ?? Date.now;
  }
  private state() {
    return this.storage.get<AuthState>('auth');
  }
  private api(server: string) {
    if (this.client?.server !== server) this.client = { server, value: this.deps.makeClient(server) };
    return this.client.value;
  }
  async status() {
    const [state, session] = await Promise.all([this.state(), this.deps.store.read()]);
    const active =
      session?.protocol === 'java-opaque-v1' &&
      session.state === 'active' &&
      session.origin === state?.server &&
      Date.parse(session.expiresAt) > this.now();
    const permissionMissing = !!state?.server && !(await this.deps.contains(serverPermission(state.server)));
    return {
      server: state?.server ?? null,
      profile: 'default',
      state: permissionMissing
        ? 'permission_missing'
        : active
          ? 'active'
          : session
            ? 'recovery_required'
            : 'logged_out',
      identity: active ? session.user : null,
      login: state?.login ? { userCode: state.login.grant.userCode, expiresAt: state.login.expiresAt } : null,
      errorCode: state?.errorCode ?? null,
    };
  }
  /** The target check and durable intake share the auth lifecycle lock with
   * login/adoption/logout. No network send belongs inside this callback. */
  async withCaptureBinding<T>(expected: CaptureBinding, action: () => Promise<T>, allowSignedOut = false) {
    return this.deps.lock('auth-lifecycle', async () => {
      const current = await this.status();
      if (
        !current.server ||
        (!allowSignedOut && current.state !== 'active') ||
        current.server !== expected.server ||
        current.identity?.id !== expected.identity?.id
      )
        throw new Error('CAPTURE_BINDING_MISMATCH');
      return action();
    });
  }
  async start(value: string) {
    const server = normalizeServer(value);
    if (!(await this.deps.contains(serverPermission(server)))) throw new Error('SERVER_PERMISSION_REQUIRED');
    // Cancel any poll before waiting on the lifecycle lock. SDK adoption is also
    // signal-fenced; logout's final clear cannot be overtaken by a late response.
    this.controller.abort();
    return this.deps.lock('auth-lifecycle', async () => {
      await this.clearSession();
      const previous = await this.state();
      if (previous) await this.storage.set('auth', { ...previous, login: null, errorCode: null });
      await this.deps.clear();
      this.controller = new AbortController();
      const grant = await this.api(server).auth.device.start('DontsKb browser extension', {
        signal: this.controller.signal,
      });
      const url = verificationUrl(grant.verificationUriComplete, server);
      const now = this.now();
      const intervalMs = Math.max(30_000, Math.min(grant.interval * 1000, 300_000));
      const state: AuthState = {
        server,
        profile: 'default',
        login: {
          id: crypto.randomUUID(),
          grant,
          expiresAt: now + Math.min(grant.expiresIn * 1000, 900_000),
          nextPollAt: now + intervalMs,
          intervalMs,
          failures: 0,
        },
        errorCode: null,
      };
      await this.storage.set('auth', state);
      await this.deps.schedule(state.login!.nextPollAt);
      await this.deps.open(url);
      return this.status();
    });
  }
  /** One alarm/event performs at most one bounded poll. Durable state survives worker suspension. */
  async resume() {
    await this.deps.lock('auth-lifecycle', async () => {
      const state = await this.state();
      const login = state?.login;
      if (!state || !login) return;
      const finish = async (code: string | null) => {
        state.login = null;
        state.errorCode = code;
        await this.storage.set('auth', state);
        await this.deps.clear();
      };
      if (login.expiresAt <= this.now()) return finish('LOGIN_EXPIRED');
      if (!(await this.deps.contains(serverPermission(state.server)))) return finish('SERVER_PERMISSION_REQUIRED');
      if (login.nextPollAt > this.now()) {
        await this.deps.schedule(login.nextPollAt);
        return;
      }
      const signal = this.controller.signal;
      try {
        await this.api(state.server).auth.device.pollOnce(login.grant, { signal });
        if (signal.aborted) return;
        await finish(null);
      } catch (error) {
        if (signal.aborted) return;
        if (
          error instanceof SdkError &&
          ['slow_down', 'rate_limited', 'authorization_pending'].includes(error.code ?? '')
        ) {
          login.failures = 0;
          login.intervalMs = Math.max(
            login.intervalMs,
            error instanceof JavaDevicePollError
              ? error.retryAfterMs
              : error.code === 'slow_down'
                ? login.intervalMs + 5000
                : 0,
          );
        } else if (error instanceof SdkError && (error.kind === 'transport' || error.kind === 'timeout')) {
          login.failures += 1;
          if (login.failures >= 3) return finish('LOGIN_NETWORK_ERROR');
        } else
          return finish(
            error instanceof SdkError && error.code === 'device_authorization_denied'
              ? 'LOGIN_DENIED'
              : 'LOGIN_EXPIRED',
          );
        login.nextPollAt = Math.min(login.expiresAt, this.now() + login.intervalMs);
        await this.storage.set('auth', state);
        await this.deps.schedule(login.nextPollAt);
      }
    });
  }
  private async clearSession() {
    const state = await this.state();
    if (state) {
      try {
        await this.api(state.server).auth.logout();
      } catch {
        /* Revocation is best effort; local logout is authoritative. */
      }
    }
    await this.deps.store.withExclusiveLock(() => this.deps.store.clear());
    this.client = null;
  }
  async logout() {
    this.controller.abort();
    await this.deps.lock('auth-lifecycle', async () => {
      await this.clearSession();
      const state = await this.state();
      if (state) await this.storage.set('auth', { ...state, login: null, errorCode: null });
      await this.deps.clear();
      this.controller = new AbortController();
    });
  }
  async sender() {
    const status = await this.status();
    if (
      status.state !== 'active' ||
      !status.server ||
      !status.identity ||
      !(await this.deps.contains(serverPermission(status.server)))
    )
      return null;
    const api = this.api(status.server);
    return { server: status.server, identity: status.identity, send: api.captures.create.bind(api.captures) };
  }
}
