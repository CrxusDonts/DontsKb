import { CliError } from '../errors.js';
import type { CommandResult } from '../output.js';
import type { CommandContext } from './context.js';
import { isValidProfileName } from '../paths.js';
import { loadConfig, mutateConfig, normalizeBaseUrl, profileSessionState } from '../config.js';

export async function configList(ctx: CommandContext): Promise<CommandResult> {
  const config = await loadConfig(ctx.layout);
  const profiles = await Promise.all(
    Object.entries(config.profiles).map(async ([name, profile]) => ({
      name,
      server: profile.baseUrl ?? null,
      current: name === config.currentProfile,
      session: await profileSessionState(ctx.layout, name),
    })),
  );
  profiles.sort((a, b) => a.name.localeCompare(b.name));
  if (!profiles.some(profile => profile.current)) {
    profiles.unshift({
      name: config.currentProfile,
      server: config.profiles[config.currentProfile]?.baseUrl ?? null,
      current: true,
      session: await profileSessionState(ctx.layout, config.currentProfile),
    });
  }
  return {
    data: {
      configDir: ctx.layout.configDir,
      stateDir: ctx.layout.stateDir,
      currentProfile: config.currentProfile,
      profiles,
    },
    text: profiles
      .map(
        profile =>
          `${profile.current ? '* ' : '  '}${profile.name}  ${profile.server ?? '(no server)'}  session: ${profile.session}`,
      )
      .join('\n'),
  };
}

export async function configUse(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const name = typeof args._positional === 'string' ? args._positional : undefined;
  if (!name) throw new CliError('usage', 'Usage: dontskb config use <profile>', {});
  if (!isValidProfileName(name)) throw new CliError('usage', `Invalid profile name: ${name}`);
  const serverInput = typeof args.server === 'string' ? args.server : undefined;
  let baseUrl: string | undefined;
  await mutateConfig(ctx.layout, config => {
    baseUrl = serverInput ? normalizeBaseUrl(serverInput) : config.profiles[name]?.baseUrl;
    config.currentProfile = name;
    if (baseUrl !== undefined) config.profiles[name] = { ...config.profiles[name], baseUrl };
  });
  return {
    data: { profile: name, server: baseUrl ?? null, currentProfile: name },
    text: `Profile "${name}" is now current${baseUrl ? ` (server ${baseUrl})` : ''}.`,
  };
}
