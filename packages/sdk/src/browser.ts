/** Browser capture entry point. Reuses the public transport and session contracts;
 * the Node-only synchronous prepared-document journal is deliberately not imported. */
import { createCaptures } from './captures.js';
import { createDeviceAuth } from './device.js';
import { SdkError } from './errors.js';
import { type SessionStore, SessionManager } from './session.js';
import { createContext, normalizeBaseUrl } from './transport.js';
export function createCaptureClient(options: {
  baseUrl: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  sessionStore?: SessionStore;
}) {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const timeoutMs = options.timeoutMs ?? 30000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2147483647)
    throw new SdkError('invalid_input', 'timeoutMs must be a positive bounded integer.');
  // SessionManager calls its stored fetch as a member; native browser fetch
  // requires the Window/Worker receiver, unlike Node fetch or most test fakes.
  const fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
  const session = new SessionManager(baseUrl, fetcher, {
    timeoutMs,
    ...(options.sessionStore ? { store: options.sessionStore } : {}),
  });
  const ctx = createContext(baseUrl, fetcher, session, timeoutMs, fetcher);
  return {
    auth: {
      device: createDeviceAuth(ctx, session, fetcher),
      logout: session.logout.bind(session),
      me: session.me.bind(session),
    },
    captures: createCaptures(ctx),
  };
}
export type CaptureClient = ReturnType<typeof createCaptureClient>;
export type { CaptureReceipt, CreateCaptureInput } from './captures.js';
export type { DeviceAuthorizationGrant } from './device.js';
export { SdkError } from './errors.js';
export type { Identity, SessionAccessRecord, SessionRecord, SessionStore } from './session.js';
