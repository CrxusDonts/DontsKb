import type { Layout } from './paths.js';
import { readJsonFile, writeJsonAtomic } from './files.js';
import { CliError } from './errors.js';
import { readSessionFile, SESSION_LOCK_OPTIONS, withFileLock } from './session-store.js';
export type ProfileConfig = { baseUrl?: string };
export type Config = { version: 1; currentProfile: string; profiles: Record<string, ProfileConfig> };

export function defaultConfig(): Config {
  return { version: 1, currentProfile: 'default', profiles: {} };
}

export async function loadConfig(layout: Layout): Promise<Config> {
  const stored = await readJsonFile<Partial<Config>>(layout.config);
  if (
    !stored ||
    stored.version !== 1 ||
    typeof stored.currentProfile !== 'string' ||
    typeof stored.profiles !== 'object' ||
    stored.profiles === null
  ) {
    return defaultConfig();
  }
  const profiles: Record<string, ProfileConfig> = {};
  for (const [name, profile] of Object.entries(stored.profiles)) {
    if (
      profile &&
      typeof profile === 'object' &&
      (profile.baseUrl === undefined || typeof profile.baseUrl === 'string')
    ) {
      profiles[name] = profile.baseUrl === undefined ? {} : { baseUrl: profile.baseUrl };
    }
  }
  return { version: 1, currentProfile: stored.currentProfile, profiles };
}

export async function saveConfig(layout: Layout, config: Config): Promise<void> {
  await writeJsonAtomic(layout.config, config);
}

export async function mutateConfig<T>(layout: Layout, mutation: (config: Config) => T | Promise<T>): Promise<T> {
  return withFileLock(layout.config, SESSION_LOCK_OPTIONS, async () => {
    const config = await loadConfig(layout);
    const result = await mutation(config);
    await saveConfig(layout, config);
    return result;
  });
}

export function normalizeBaseUrl(value: string): string {
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
      throw new Error();
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    throw new CliError('usage', `Invalid server URL: ${value}`);
  }
}

export async function profileSessionState(
  layout: Layout,
  profile: string,
): Promise<'active' | 'recovery_required' | 'logged_out'> {
  const record = await readSessionFile(layout.profile(profile).session);
  if (!record) return 'logged_out';
  return record.state;
}
