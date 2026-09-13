import type { components } from '@dontskb/api-client';
import type { SdkContext } from './context.js';
import { httpError, SdkError } from './errors.js';
import type { Identity, SessionManager } from './session.js';

export type DeviceAuthorizationGrant = components['schemas']['DeviceAuthorizationResponseDto'];
export type DeviceRequestOptions = { signal?: AbortSignal };
export type DeviceApprovalOptions = DeviceRequestOptions & {
  /** Overrides the server-provided poll interval; SLOW_DOWN responses still raise it. */
  intervalMs?: number;
  onPoll?: (attempt: number) => void;
};

const aborted = () => new SdkError('abort', 'Request canceled.');
const SLOW_DOWN_INCREMENT_MS = 5_000;
const MAX_CONSECUTIVE_TRANSPORT_FAILURES = 3;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(aborted());
    const timer = setTimeout(
      () => {
        signal?.removeEventListener('abort', abort);
        resolve();
      },
      Math.min(ms, 2_147_483_647),
    );
    const abort = () => {
      clearTimeout(timer);
      reject(aborted());
    };
    signal?.addEventListener('abort', abort, { once: true });
  });
}

function assertGrant(value: unknown): DeviceAuthorizationGrant {
  const grant = value as Partial<DeviceAuthorizationGrant> | null;
  if (
    !grant ||
    typeof grant.deviceCode !== 'string' ||
    grant.deviceCode.length !== 43 ||
    typeof grant.userCode !== 'string' ||
    !grant.userCode ||
    typeof grant.verificationUri !== 'string' ||
    !grant.verificationUri ||
    typeof grant.verificationUriComplete !== 'string' ||
    !grant.verificationUriComplete ||
    typeof grant.expiresIn !== 'number' ||
    !(grant.expiresIn > 0) ||
    typeof grant.interval !== 'number' ||
    !(grant.interval > 0)
  ) {
    throw new SdkError('transport', 'Device authorization response could not be used.');
  }
  return grant as DeviceAuthorizationGrant;
}

function assertPair(value: unknown): components['schemas']['TokenPairDto'] {
  const pair = value as Partial<components['schemas']['TokenPairDto']> | null;
  if (
    !pair ||
    typeof pair.accessToken !== 'string' ||
    !pair.accessToken ||
    typeof pair.refreshToken !== 'string' ||
    !pair.refreshToken ||
    typeof pair.expiresIn !== 'number' ||
    !(pair.expiresIn > 0) ||
    typeof pair.refreshExpiresAt !== 'string' ||
    !Number.isFinite(Date.parse(pair.refreshExpiresAt))
  ) {
    throw new SdkError('transport', 'Device approval response could not be used.');
  }
  return pair as components['schemas']['TokenPairDto'];
}

async function post(
  fetcher: typeof globalThis.fetch,
  ctx: SdkContext,
  path: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<unknown> {
  const timeout = AbortSignal.timeout(ctx.timeoutMs);
  const merged = signal ? AbortSignal.any([timeout, signal]) : timeout;
  try {
    const response = await fetcher(`${ctx.baseUrl}/api/v1/auth/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      redirect: 'error',
      signal: merged,
    });
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) throw httpError(response.status, data);
    return data;
  } catch (error) {
    if (merged.aborted)
      throw new SdkError(
        timeout.aborted ? 'timeout' : 'abort',
        timeout.aborted ? 'Request timed out.' : 'Request canceled.',
      );
    if (error instanceof SdkError) throw error;
    throw new SdkError('transport', 'Device authorization request failed.');
  }
}

export function createDeviceAuth(ctx: SdkContext, session: SessionManager, fetcher: typeof globalThis.fetch) {
  return {
    /** One resumable polling step for event-driven hosts. Pending/slow-down errors are
     * returned to the caller, which owns durable deadlines and scheduling. */
    async pollOnce(grant: DeviceAuthorizationGrant, options: DeviceRequestOptions = {}): Promise<Identity> {
      const checked = assertGrant(grant);
      const pair = assertPair(
        await post(fetcher, ctx, 'device/token', { deviceCode: checked.deviceCode }, options.signal),
      );
      return session.adopt(pair, options);
    },
    async start(displayName: string, options: DeviceRequestOptions = {}): Promise<DeviceAuthorizationGrant> {
      if (typeof displayName !== 'string' || displayName.length < 1 || displayName.length > 100) {
        throw new SdkError('invalid_input', 'displayName must be 1-100 characters.');
      }
      return assertGrant(await post(fetcher, ctx, 'device/authorize', { displayName }, options.signal));
    },
    /** Polls until the user approves, denies, or the grant expires; on approval the
     * returned pair is adopted into the session. Never logs or returns credentials. */
    async awaitApproval(grant: DeviceAuthorizationGrant, options: DeviceApprovalOptions = {}): Promise<Identity> {
      const checked = assertGrant(grant);
      const deadline = Date.now() + checked.expiresIn * 1000;
      let intervalMs = options.intervalMs ?? checked.interval * 1000;
      let transportFailures = 0;
      for (let attempt = 0; ; attempt += 1) {
        if (Date.now() >= deadline)
          throw new SdkError('http', 'Device authorization expired before approval.', { code: 'EXPIRED_TOKEN' });
        options.onPoll?.(attempt);
        let pair: components['schemas']['TokenPairDto'];
        try {
          pair = assertPair(
            await post(fetcher, ctx, 'device/token', { deviceCode: checked.deviceCode }, options.signal),
          );
        } catch (error) {
          if (!(error instanceof SdkError)) throw error;
          if (error.code === 'AUTHORIZATION_PENDING') {
            await sleep(intervalMs, options.signal);
            continue;
          }
          if (error.code === 'SLOW_DOWN') {
            intervalMs += SLOW_DOWN_INCREMENT_MS;
            await sleep(intervalMs, options.signal);
            continue;
          }
          if (error.kind === 'transport' || error.kind === 'timeout') {
            if ((transportFailures += 1) >= MAX_CONSECUTIVE_TRANSPORT_FAILURES) throw error;
            await sleep(intervalMs, options.signal);
            continue;
          }
          throw error;
        }
        transportFailures = 0;
        return session.adopt(pair, { ...(options.signal ? { signal: options.signal } : {}) });
      }
    },
  };
}
