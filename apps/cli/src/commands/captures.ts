import { randomUUID } from 'node:crypto';
import type { CaptureListQuery, CreateCaptureInput } from '@dontskb/sdk';
import { openProfileClient } from '../client.js';
import { CliError, toCliError } from '../errors.js';
import { readTextInput } from '../input.js';
import { type CommandResult, say } from '../output.js';
import { captureWebUrl } from '../presentation.js';
import type { CommandContext } from './context.js';
import { stringArg } from './docs.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function uuid(value: unknown, label: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new CliError('usage', `${label} requires a UUID.`);
  return value;
}
function text(args: Record<string, unknown>, name: string, max: number): string | undefined {
  const value = args[name];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || [...value].length > max)
    throw new CliError('usage', `--${name} accepts at most ${max} Unicode characters.`);
  return value;
}
function revision(args: Record<string, unknown>): number {
  const value = args['base-revision'];
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new CliError('usage', '--base-revision requires a positive decimal integer.');
  return Number(value);
}

export async function capturesCreate(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const url = stringArg(args, 'url');
  const file = stringArg(args, 'text-file');
  if ((url === undefined) === (file === undefined))
    throw new CliError('usage', 'Provide exactly one of: --url, --text-file.');
  if (url !== undefined) {
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol) || [...url].length > 4096) throw new Error();
    } catch {
      throw new CliError('usage', '--url requires an HTTP(S) URL of at most 4096 Unicode characters.');
    }
  }
  const rawText = url ?? (await readTextInput(file, 'text-file', ctx.signal));
  if ([...rawText].length > 20_000)
    throw new CliError('usage', 'Capture text accepts at most 20000 Unicode characters.');
  const userTitle = text(args, 'title', 300);
  const note = text(args, 'note', 10_000);
  const assets = args['asset-id'];
  const assetIds = assets === undefined ? undefined : Array.isArray(assets) ? assets : [assets];
  if (assetIds && assetIds.length > 20) throw new CliError('usage', 'At most 20 --asset-id values are allowed.');
  const validatedAssets = assetIds?.map(value => uuid(value, '--asset-id'));
  const clientOperationId =
    args['operation-id'] === undefined ? randomUUID() : uuid(args['operation-id'], '--operation-id');
  const body: CreateCaptureInput = {
    rawText,
    source: 'cli',
    clientOperationId,
    ...(url === undefined ? {} : { sourceUrl: url }),
    ...(userTitle === undefined ? {} : { userTitle }),
    ...(note === undefined ? {} : { note }),
    ...(validatedAssets === undefined ? {} : { assetIds: validatedAssets }),
  };
  const { client, baseUrl } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  // A stable diagnostic is emitted before the write, including when the process later loses its response.
  say(JSON.stringify({ event: 'capture_create', operationId: clientOperationId }));
  try {
    const receipt = await client.captures.create(body, { signal: ctx.signal });
    const webUrl = captureWebUrl(baseUrl, receipt.captureId);
    return {
      data: { ...receipt, webUrl },
      text: `Saved capture ${receipt.captureId} (preview: ${receipt.previewStatus}). ${webUrl}`,
    };
  } catch (error) {
    const cli = toCliError(error);
    throw new CliError(cli.code, cli.message, {
      exitCode: cli.exitCode,
      retryable: cli.retryable,
      ...(cli.code === 'unknown_outcome'
        ? {
            nextAction: `Retry captures create with --operation-id ${clientOperationId} and exactly the same input (file/stdin bytes, URL, title, note, and assets). Do not generate a new operation ID.`,
          }
        : cli.nextAction === undefined
          ? {}
          : { nextAction: cli.nextAction }),
      extra: { ...cli.extra, operationId: clientOperationId },
    });
  }
}

export async function capturesList(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const query: CaptureListQuery = {};
  for (const name of ['query', 'cursor'] as const) {
    const value = stringArg(args, name);
    if (value !== undefined) query[name] = value;
  }
  const kind = stringArg(args, 'kind');
  if (kind !== undefined) {
    if (kind !== 'note' && kind !== 'link' && kind !== 'quote' && kind !== 'image')
      throw new CliError('usage', 'Invalid --kind.');
    query.kind = kind;
  }
  const source = stringArg(args, 'source');
  if (source !== undefined) {
    if (source !== 'web' && source !== 'cli' && source !== 'extension')
      throw new CliError('usage', 'Invalid --source.');
    query.source = source;
  }
  if (args.trashed === true) query.trashed = true;
  if (args.limit !== undefined) {
    const value = args.limit;
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || Number(value) > 50)
      throw new CliError('usage', '--limit requires an integer from 1 to 50.');
    query.limit = Number(value);
  }
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const result = await client.captures.list(query, { signal: ctx.signal });
  return { data: result, text: `${result.items.length} capture(s)${result.nextCursor ? ' (more available)' : ''}.` };
}

export async function capturesGet(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const id = uuid(args._positional, 'Capture id');
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  return { data: await client.captures.get(id, { signal: ctx.signal }) };
}

export async function capturesUpdate(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const id = uuid(args._positional, 'Capture id');
  const baseRevision = revision(args);
  const userTitle = text(args, 'title', 300);
  const note = text(args, 'note', 10_000);
  if (userTitle === undefined && note === undefined) throw new CliError('usage', 'Provide --title or --note.');
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  return {
    data: await client.captures.update(
      id,
      {
        baseRevision,
        ...(userTitle === undefined ? {} : { userTitle: userTitle === 'null' ? null : userTitle }),
        ...(note === undefined ? {} : { note: note === 'null' ? null : note }),
      },
      { signal: ctx.signal },
    ),
  };
}
async function lifecycle(
  ctx: CommandContext,
  args: Record<string, unknown>,
  action: 'trash' | 'restore',
): Promise<CommandResult> {
  const id = uuid(args._positional, 'Capture id');
  const baseRevision = revision(args);
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  return { data: await client.captures[action](id, { baseRevision }, { signal: ctx.signal }) };
}
export const capturesTrash = (ctx: CommandContext, args: Record<string, unknown>) => lifecycle(ctx, args, 'trash');
export const capturesRestore = (ctx: CommandContext, args: Record<string, unknown>) => lifecycle(ctx, args, 'restore');
