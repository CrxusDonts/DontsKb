import { createAssets } from './assets.js';
import { createCaptures } from './captures.js';
import type { ChangeJournal } from './changes.js';
import { createChanges } from './changes.js';
import { createDeviceAuth } from './device.js';
import { createDocuments, createSearch } from './documents.js';
import { SdkError } from './errors.js';
import type { SessionStore } from './session.js';
import { SessionManager } from './session.js';
import { createContext, normalizeBaseUrl } from './transport.js';

export interface DontsKbClientOptions {
  baseUrl: string;
  fetch?: typeof globalThis.fetch;
  /** Byte transfer only; receives no application credentials. */
  objectFetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  sessionStore?: SessionStore;
  journal?: ChangeJournal;
}
export function createDontsKbClient(options: DontsKbClientOptions) {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const timeoutMs = options.timeoutMs ?? 30_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647)
    throw new SdkError('invalid_input', 'timeoutMs must be a positive bounded integer.');
  const fetcher = options.fetch ?? globalThis.fetch;
  const session = new SessionManager(baseUrl, fetcher, {
    timeoutMs,
    ...(options.sessionStore ? { store: options.sessionStore } : {}),
  });
  const ctx = createContext(baseUrl, fetcher, session, timeoutMs, options.objectFetch ?? fetcher);
  return {
    auth: {
      login: session.login.bind(session),
      me: session.me.bind(session),
      logout: session.logout.bind(session),
      identity: session.identity.bind(session),
      device: createDeviceAuth(ctx, session, fetcher),
    },
    documents: createDocuments(ctx),
    search: createSearch(ctx),
    changes: createChanges(ctx, options.journal),
    assets: createAssets(ctx),
    captures: createCaptures(ctx),
  };
}
export type DontsKbClient = ReturnType<typeof createDontsKbClient>;
