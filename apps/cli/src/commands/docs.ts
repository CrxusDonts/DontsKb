import { CliError } from '../errors.js';
import type { CommandResult } from '../output.js';
import type { CommandContext } from './context.js';
import { openProfileClient } from '../client.js';
import { fromMarkdown } from '@dontskb/editor/markdown';
import { readTextInput } from '../input.js';
import { documentWebUrl } from '../presentation.js';
import { say } from '../output.js';

export function stringArg(args: Record<string, unknown>, name: string): string | undefined {
  const value = args[name];
  if (value === undefined || value === false) return undefined;
  if (typeof value !== 'string' || !value.trim()) throw new CliError('usage', `--${name} requires a value.`);
  return value.trim();
}

export function numberArg(args: Record<string, unknown>, name: string): number | undefined {
  const value = args[name];
  if (value === undefined || value === false) return undefined;
  const parsed = Number(value);
  if (typeof value !== 'string' || !Number.isSafeInteger(parsed) || parsed < 1)
    throw new CliError('usage', `--${name} requires a positive integer.`);
  return parsed;
}

export function requireId(
  args: Record<string, unknown>,
  positional: string | undefined,
  label = 'document id',
): string {
  if (!positional) throw new CliError('usage', `Missing ${label}.`);
  return positional;
}

const VIEWS = new Set(['markdown', 'outline', 'blocks']);

export async function searchCommand(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const query = args._positional;
  if (typeof query !== 'string' || !query.trim())
    throw new CliError('usage', 'Missing search query.', {
      nextAction:
        'Usage: dontskb search "<query>" [--scope documents|captures|all] [--tag <tag>] [--cursor <cursor>] [--limit <n>]',
    });
  const scope = stringArg(args, 'scope') ?? 'all';
  if (scope !== 'documents' && scope !== 'captures' && scope !== 'all')
    throw new CliError('usage', 'Invalid --scope (documents, captures, all).');
  const tag = stringArg(args, 'tag');
  const cursor = stringArg(args, 'cursor');
  const limit = numberArg(args, 'limit');
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const result = await client.search.query(
    {
      q: query,
      scope,
      ...(tag === undefined ? {} : { tag }),
      ...(cursor === undefined ? {} : { cursor }),
      ...(limit === undefined ? {} : { limit }),
    },
    { signal: ctx.signal },
  );
  return { data: result, text: `${result.items.length} result(s)${result.nextCursor ? ' (more available)' : ''}` };
}

export async function docsTree(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const includeTrashed = args['include-trashed'] === true;
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const result = await client.documents.tree({ signal: ctx.signal });
  if (includeTrashed) return { data: result };
  const items = (result.items as { status?: string }[]).filter(item => item.status !== 'trashed');
  return { data: { items }, text: `${items.length} page(s).` };
}

export async function docsRead(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const id = requireId(args, args._positional as string | undefined);
  const view = stringArg(args, 'view');
  if (view !== undefined && !VIEWS.has(view))
    throw new CliError('usage', `Invalid --view: ${view} (markdown, outline, blocks).`);
  const blockId = stringArg(args, 'block-id');
  const cursor = stringArg(args, 'cursor');
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const result = await client.documents.read(
    id,
    {
      ...(view === undefined ? {} : { view: view as 'markdown' | 'outline' | 'blocks' }),
      ...(blockId === undefined ? {} : { blockId }),
      ...(cursor === undefined ? {} : { cursor }),
    },
    { signal: ctx.signal },
  );
  return {
    data: result,
    text: `Revision ${result.revision}, ${result.totalBlocks} block(s)${result.hasMore ? ', more pages' : ''}.`,
  };
}

export async function docsGet(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const id = requireId(args, args._positional as string | undefined);
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const result = await client.documents.get(id, { signal: ctx.signal });
  return { data: result, text: `${result.title} (revision ${result.revision}).` };
}

export async function docsCreate(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const title = stringArg(args, 'title');
  if (!title)
    throw new CliError('usage', '--title is required.', {
      nextAction: 'Usage: dontskb docs create --title "New page" [--markdown-file <file|->] [--parent-id <id>]',
    });
  const markdownFile = stringArg(args, 'markdown-file');
  const imported =
    markdownFile === undefined ? undefined : fromMarkdown(await readTextInput(markdownFile, 'markdown-file'));
  if (imported?.warnings.length) say(`Markdown import warnings: ${JSON.stringify(imported.warnings)}`);
  const { client, baseUrl } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const result = await client.documents.create(
    {
      title,
      ...(imported === undefined
        ? {}
        : { content: imported.content, contentSchemaVersion: imported.contentSchemaVersion }),
      ...(stringArg(args, 'parent-id') === undefined ? {} : { parentId: stringArg(args, 'parent-id')! }),
    },
    { signal: ctx.signal },
  );
  const webUrl = documentWebUrl(baseUrl, result.id);
  return {
    data: ctx.verbose
      ? { ...result, webUrl }
      : {
          documentId: result.id,
          title: result.title,
          revision: result.revision,
          status: result.status,
          webUrl,
        },
    text: `Created "${result.title}" (${result.id}). ${webUrl}`,
  };
}

export async function docsMove(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const id = requireId(args, args._positional as string | undefined);
  const baseRevision = numberArg(args, 'base-revision');
  if (baseRevision === undefined) throw new CliError('usage', '--base-revision is required.');
  const parentId = stringArg(args, 'parent-id');
  const beforeId = stringArg(args, 'before-id');
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const result = await client.documents.move(
    id,
    {
      baseRevision,
      targetParentId: parentId === 'null' ? null : (parentId ?? null),
      beforeDocumentId: beforeId === 'null' ? null : (beforeId ?? null),
    },
    { signal: ctx.signal },
  );
  return { data: result, text: `Moved "${result.title}".` };
}

async function lifecycle(
  ctx: CommandContext,
  args: Record<string, unknown>,
  action: 'trash' | 'restore',
): Promise<CommandResult> {
  const id = requireId(args, args._positional as string | undefined);
  const baseRevision = numberArg(args, 'base-revision');
  if (baseRevision === undefined) throw new CliError('usage', '--base-revision is required.');
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const result = await (action === 'trash'
    ? client.documents.trash(id, { baseRevision }, { signal: ctx.signal })
    : client.documents.restore(id, { baseRevision }, { signal: ctx.signal }));
  return { data: result, text: `${action === 'trash' ? 'Trashed' : 'Restored'} "${result.title}".` };
}

export const docsTrash = (ctx: CommandContext, args: Record<string, unknown>) => lifecycle(ctx, args, 'trash');
export const docsRestore = (ctx: CommandContext, args: Record<string, unknown>) => lifecycle(ctx, args, 'restore');

export async function docsVersions(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const id = requireId(args, args._positional as string | undefined);
  const cursor = stringArg(args, 'cursor');
  const limit = numberArg(args, 'limit');
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const result = await client.documents.listVersions(
    id,
    {
      ...(cursor === undefined ? {} : { cursor }),
      ...(limit === undefined ? {} : { limit }),
    },
    { signal: ctx.signal },
  );
  return { data: result, text: `${result.items.length} version(s).` };
}

export async function docsVersion(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const id = args._positional as string | undefined;
  const versionId = args._second as string | undefined;
  if (!id || !versionId) throw new CliError('usage', 'Usage: dontskb docs version <documentId> <versionId>');
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const result = await client.documents.getVersion(id, versionId, { signal: ctx.signal });
  return { data: result, text: `Version ${versionId}.` };
}

export async function blocksGet(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const id = requireId(args, args._positional as string | undefined);
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const result = await client.documents.blocks(
    id,
    {
      ...(stringArg(args, 'block-id') === undefined ? {} : { blockId: stringArg(args, 'block-id')! }),
    },
    { signal: ctx.signal },
  );
  return { data: result, text: `Revision ${result.revision}, ${result.items.length} block(s).` };
}
