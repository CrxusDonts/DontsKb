import { hostname } from 'node:os';
import { CliError, toCliError } from '../errors.js';
import { say, type CommandResult } from '../output.js';
import type { CommandContext } from './context.js';
import { loadConfig, saveConfig } from '../config.js';
import { openProfileClient } from '../client.js';
import { openBrowser } from '../browser.js';
import { COMMAND_LOCK_OPTIONS, readSessionFile, withFileLock } from '../session-store.js';

function stringArg(args: Record<string, unknown>, name: string): string | undefined {
  const value = args[name];
  if (value === undefined || value === false) return undefined;
  if (typeof value !== 'string' || !value.trim()) throw new CliError('usage', `--${name} requires a value.`);
  return value.trim();
}

/** Device authorization flow. Deliberately does NOT take the command lock: the
 * approval wait must never block other commands on the same profile. */
export async function authLogin(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const noBrowser = args['no-browser'] === true;
  const serverInput = stringArg(args, 'server');
  const nameInput = stringArg(args, 'name');
  const displayName = (nameInput ?? `dontskb CLI on ${hostname()}`).slice(0, 100);

  const stored = (await loadConfig(ctx.layout)).profiles[ctx.profile]?.baseUrl;
  if (!serverInput && !stored) {
    throw new CliError('usage', 'No server configured for this profile.', {
      nextAction: 'Run: dontskb auth login --server <url>',
    });
  }

  const { client, baseUrl } = await openProfileClient(ctx.layout, ctx.profile, {
    timeoutMs: ctx.timeoutMs,
    ...(serverInput ? { baseUrl: serverInput } : {}),
  });
  const grant = await client.auth.device.start(displayName, { signal: ctx.signal });
  say(`Open this URL to approve access for "${displayName}":`);
  say(`  ${grant.verificationUriComplete}`);
  say(`Confirmation code: ${grant.userCode}`);
  if (!noBrowser)
    say(`Browser: ${openBrowser(grant.verificationUriComplete) ? 'opened' : 'not available, use the URL above'}`);
  say('Waiting for approval... (Ctrl+C to cancel)');

  const identity = await client.auth.device.awaitApproval(grant, {
    signal: ctx.signal,
    onPoll: () => process.stderr.write('.'),
  });
  process.stderr.write('\n');

  if (serverInput) {
    const next = await loadConfig(ctx.layout);
    next.profiles[ctx.profile] = { ...next.profiles[ctx.profile], baseUrl };
    await saveConfig(ctx.layout, next);
  }
  return {
    data: { profile: ctx.profile, server: baseUrl, userId: identity.userId, workspaceId: identity.workspaceId },
    text: `Signed in as ${identity.userId} on ${baseUrl} (profile "${ctx.profile}").`,
  };
}

export async function authStatus(ctx: CommandContext): Promise<CommandResult> {
  const config = await loadConfig(ctx.layout);
  const stored = config.profiles[ctx.profile]?.baseUrl;
  const base = { profile: ctx.profile, server: stored ?? null };
  const record = await readSessionFile(ctx.layout.profile(ctx.profile).session);
  if (!record) return { data: { ...base, state: 'logged_out' }, text: `Profile "${ctx.profile}" is not signed in.` };
  if (record.state === 'recovery_required') {
    return {
      data: { ...base, state: 'recovery_required' },
      text: `Profile "${ctx.profile}" needs sign-in (recovery required).`,
    };
  }
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  try {
    const identity = await client.auth.me({ signal: ctx.signal });
    return {
      data: {
        ...base,
        state: 'active',
        userId: identity.userId,
        workspaceId: identity.workspaceId,
        refreshExpiresAt: record.refreshExpiresAt,
      },
      text: `Profile "${ctx.profile}" is signed in as ${identity.userId} on ${base.server}.`,
    };
  } catch (error) {
    const code = toCliError(error).code;
    return {
      data: { ...base, state: 'invalid', error: code },
      text: `Profile "${ctx.profile}" has a session that no longer works (${code}).`,
    };
  }
}

export async function authLogout(ctx: CommandContext): Promise<CommandResult> {
  const config = await loadConfig(ctx.layout);
  if (!config.profiles[ctx.profile]?.baseUrl) {
    return { data: { profile: ctx.profile, state: 'logged_out' }, text: `Profile "${ctx.profile}" is not signed in.` };
  }
  const paths = ctx.layout.profile(ctx.profile);
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  await withFileLock(paths.commandLock, COMMAND_LOCK_OPTIONS, async () => {
    await client.auth.logout();
  });
  return { data: { profile: ctx.profile, state: 'logged_out' }, text: `Profile "${ctx.profile}" signed out.` };
}
