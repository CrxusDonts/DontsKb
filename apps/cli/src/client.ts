import { createDontsKbClient, type DontsKbClient, type SessionStore } from '@dontskb/sdk';
import type { Layout } from './paths.js';
import { loadConfig, normalizeBaseUrl } from './config.js';
import { fileJournal } from './journal.js';
import { fileSessionStore } from './session-store.js';
import { CliError } from './errors.js';

export type ClientOptions = { timeoutMs?: number; baseUrl?: string };

/** Builds the SDK client bound to a profile's server, session store, and journal.
 * An explicit baseUrl (for example `auth login --server`) overrides the stored one. */
export async function openProfileClient(
  layout: Layout,
  profile: string,
  options: ClientOptions = {},
): Promise<{ client: DontsKbClient; baseUrl: string }> {
  const stored = (await loadConfig(layout)).profiles[profile]?.baseUrl;
  const source = options.baseUrl ?? stored;
  if (!source) {
    throw new CliError('usage', `Profile "${profile}" has no server configured.`, {
      nextAction: 'Run: dontskb auth login --server <url>',
    });
  }
  const baseUrl = normalizeBaseUrl(source);
  const paths = layout.profile(profile);
  const store: SessionStore = fileSessionStore(paths.session);
  const client = createDontsKbClient({
    baseUrl,
    sessionStore: store,
    journal: fileJournal(paths.journal),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  });
  return { client, baseUrl };
}
