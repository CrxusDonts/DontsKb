import { randomUUID } from 'node:crypto';
import { CURRENT_CONTENT_SCHEMA_VERSION } from '@dontskb/editor';
import { htmlBlock, type DontsKbClient } from '@dontskb/sdk';
import { openProfileClient } from '../client.js';
import { CliError, toCliError } from '../errors.js';
import {
  creationDigest,
  htmlCreationStore,
  requireUuid,
  type HtmlCreation,
  type HtmlCreationReceipt,
} from '../html-creations.js';
import { htmlDefaultTitle, inspectHtmlInput } from '../html-input.js';
import { say, type CommandResult } from '../output.js';
import { documentWebUrl } from '../presentation.js';
import {
  assertTargetRevision,
  ensureAsset,
  finishPrepared,
  prepareResourceEdits,
  readBlock,
  requireAnchor,
  requireBaseRevision,
  requireBlockType,
  requireString,
  writeBytes,
} from '../resources.js';
import type { CommandContext } from './context.js';
import { numberArg, requireId, stringArg } from './docs.js';

function displayAttributes(args: Record<string, unknown>) {
  const title = stringArg(args, 'title');
  if (title !== undefined && title.length > 200) throw new CliError('usage', '--title accepts at most 200 characters.');
  const rawCaption = args.caption;
  if (rawCaption !== undefined && (typeof rawCaption !== 'string' || rawCaption.length > 2000))
    throw new CliError('usage', '--caption accepts at most 2000 characters.');
  const height = numberArg(args, 'height');
  if (height !== undefined && (height < 280 || height > 960))
    throw new CliError('usage', '--height must be between 280 and 960.');
  const external = stringArg(args, 'external-resources');
  if (external !== undefined && external !== 'on' && external !== 'off')
    throw new CliError('usage', '--external-resources must be on or off.');
  return {
    ...(title === undefined ? {} : { title }),
    ...(rawCaption === undefined ? {} : { caption: rawCaption === 'null' ? null : (rawCaption as string) }),
    ...(height === undefined ? {} : { height }),
    ...(external === undefined ? {} : { externalResources: external === 'on' }),
  };
}

async function source(ctx: CommandContext, args: Record<string, unknown>) {
  return inspectHtmlInput(
    requireString(args, 'file', 'an HTML file or stdin (-)'),
    stringArg(args, 'filename'),
    ctx.signal,
  );
}

export async function htmlInsert(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const id = requireId(args, args._positional as string | undefined);
  const revision = requireBaseRevision(args);
  const anchor = requireAnchor(args);
  const display = displayAttributes(args);
  const info = await source(ctx, args);
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  await assertTargetRevision(client, ctx, id, revision);
  const asset = await ensureAsset(ctx, client, ctx.layout, ctx.profile, info);
  const block = htmlBlock({
    asset,
    title: htmlDefaultTitle(info.filename, info.path === '-' && args.filename === undefined),
    ...display,
  });
  const prepared = await prepareResourceEdits(ctx, client, id, revision, [
    { type: 'insert', ...anchor, blocks: [block] },
  ]);
  return finishPrepared(ctx, prepared, stringArg(args, 'out'));
}

export async function htmlReplace(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const id = requireId(args, args._positional as string | undefined);
  const revision = requireBaseRevision(args);
  const blockId = requireString(args, 'block-id', 'the target HTML block id');
  const info = await source(ctx, args);
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  await assertTargetRevision(client, ctx, id, revision);
  requireBlockType(await readBlock(client, ctx, id, blockId), 'htmlEmbed');
  const asset = await ensureAsset(ctx, client, ctx.layout, ctx.profile, info);
  const { assetId, filename, mimeType, size } = htmlBlock({ asset, title: 'HTML' }).attrs;
  const prepared = await prepareResourceEdits(ctx, client, id, revision, [
    { type: 'set_attributes', blockId, attributes: { assetId, filename, mimeType, size } },
  ]);
  return finishPrepared(ctx, prepared, stringArg(args, 'out'));
}

export async function htmlUpdate(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const id = requireId(args, args._positional as string | undefined);
  const revision = requireBaseRevision(args);
  const blockId = requireString(args, 'block-id', 'the target HTML block id');
  const attributes = displayAttributes(args);
  if (!Object.keys(attributes).length)
    throw new CliError('usage', 'Provide --title, --caption, --height or --external-resources.');
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  await assertTargetRevision(client, ctx, id, revision);
  requireBlockType(await readBlock(client, ctx, id, blockId), 'htmlEmbed');
  const prepared = await prepareResourceEdits(ctx, client, id, revision, [
    { type: 'set_attributes', blockId, attributes },
  ]);
  return finishPrepared(ctx, prepared, stringArg(args, 'out'));
}

async function sendCreation(ctx: CommandContext, client: DontsKbClient, record: HtmlCreation): Promise<CommandResult> {
  const operationId = record.request.operationId;
  if (record.receipt) return { data: record.receipt, text: `Already saved: ${record.receipt.webUrl}` };
  say(JSON.stringify({ event: 'html_create', operationId }));
  let receipt: HtmlCreationReceipt;
  try {
    const document = await client.documents.create(record.request, { signal: ctx.signal });
    receipt = {
      documentId: document.id,
      title: document.title,
      revision: document.revision,
      status: document.status,
      operationId,
      webUrl: documentWebUrl(record.baseUrl, document.id),
    };
  } catch (error) {
    const cli = toCliError(error);
    throw new CliError(cli.code, cli.message, {
      exitCode: cli.exitCode,
      retryable: cli.retryable,
      nextAction: `Preserve this operation. Run: dontskb html resume ${operationId} with the same profile. Do not create another page while its outcome is unknown.`,
      extra: { ...cli.extra, operationId },
    });
  }
  try {
    await htmlCreationStore(ctx.layout, ctx.profile).save({ ...record, receipt });
  } catch {
    throw new CliError('journal', 'The HTML page was created, but its local receipt could not be saved.', {
      extra: { outcome: 'succeeded', operationId, receipt },
      nextAction:
        'The page exists. Preserve the recovery record; repair local storage, then resume the same operation to recover its receipt.',
    });
  }
  return { data: receipt, text: `Saved HTML page "${receipt.title}". ${receipt.webUrl}` };
}

export async function htmlCreate(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const display = displayAttributes(args);
  const parent = stringArg(args, 'parent-id');
  if (parent !== undefined) requireUuid(parent, '--parent-id');
  const info = await source(ctx, args);
  const { client, baseUrl } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const identity = await client.auth.me({ signal: ctx.signal });
  if (parent !== undefined) {
    const target = await client.documents.get(parent, { signal: ctx.signal });
    if (target.status !== 'active') throw new CliError('usage', 'The parent page must be active.');
  }
  const asset = await ensureAsset(ctx, client, ctx.layout, ctx.profile, info);
  const block = htmlBlock({
    asset,
    title: htmlDefaultTitle(info.filename, info.path === '-' && args.filename === undefined),
    ...display,
  });
  const operationId = randomUUID();
  const request = {
    operationId,
    title: block.attrs.title as string,
    parentId: parent ?? null,
    contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    content: { type: 'doc', content: [{ ...block, attrs: { ...block.attrs, blockId: operationId } }] },
  };
  const record: HtmlCreation = {
    version: 1,
    baseUrl,
    identity,
    request,
    digest: creationDigest(request),
    createdAt: new Date().toISOString(),
  };
  try {
    await htmlCreationStore(ctx.layout, ctx.profile).save(record);
  } catch {
    throw new CliError('journal', 'Cannot save the HTML creation recovery record; no page was created.', {
      extra: { outcome: 'not_sent', assetId: asset.id },
    });
  }
  return sendCreation(ctx, client, record);
}

export async function htmlResume(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const operationId = requireId(args, args._positional as string | undefined, 'operation id');
  const record = await htmlCreationStore(ctx.layout, ctx.profile).read(operationId);
  const { client, baseUrl } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  if (baseUrl !== record.baseUrl)
    throw new CliError('access_denied', 'This HTML creation belongs to a different server.');
  const identity = await client.auth.me({ signal: ctx.signal });
  if (identity.userId !== record.identity.userId || identity.workspaceId !== record.identity.workspaceId)
    throw new CliError('access_denied', 'This HTML creation belongs to a different account or workspace.');
  return sendCreation(ctx, client, record);
}

export async function htmlPending(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const limit = numberArg(args, 'limit') ?? 50;
  const items = await htmlCreationStore(ctx.layout, ctx.profile).pending(limit);
  return {
    data: { items },
    text: items.length
      ? items.map(item => `${item.operationId}  ${item.title}  (${item.baseUrl})`).join('\n')
      : 'No pending HTML page creations.',
  };
}

export async function htmlDownload(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const id = requireId(args, args._positional as string | undefined);
  const out = requireString(args, 'out', 'an output HTML path');
  if (out === '-') throw new CliError('usage', '--out requires a local file path; stdout contains the JSON receipt.');
  const blockId = stringArg(args, 'block-id');
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  let block;
  if (blockId !== undefined) block = await readBlock(client, ctx, id, blockId);
  else {
    const document = await client.documents.get(id, { signal: ctx.signal });
    const nodes = document.content.content as { type: string; attrs?: Record<string, unknown> }[] | undefined;
    const only = nodes?.length === 1 ? nodes[0] : undefined;
    if (only?.type !== 'htmlEmbed' || !only.attrs || typeof only.attrs.blockId !== 'string')
      throw new CliError(
        'usage',
        'This is not a standalone HTML page. Read its blocks, then pass --block-id to select an HTML embed.',
      );
    block = { type: only.type, blockId: only.attrs.blockId, attrs: only.attrs };
  }
  requireBlockType(block, 'htmlEmbed');
  const assetId =
    typeof block.attrs.assetId === 'string' ? requireUuid(block.attrs.assetId, 'HTML asset ID') : undefined;
  if (!assetId) throw new CliError('usage', 'The HTML block has no source asset.');
  const bytes = await client.assets.download(assetId, { signal: ctx.signal });
  await writeBytes(out, bytes);
  return {
    data: { documentId: id, blockId: block.blockId, assetId, path: out, size: bytes.byteLength },
    text: `Downloaded original HTML to ${out}.`,
  };
}
