import { attachmentBlock, attachmentAttributesPatch } from '@dontskb/sdk';
import type { CommandResult } from '../output.js';
import {
  assertTargetRevision,
  ensureAsset,
  finishPrepared,
  inspectAssetFile,
  prepareResourceEdits,
  readBlock,
  requireAnchor,
  requireBaseRevision,
  requireBlockType,
  requireString,
} from '../resources.js';
import type { CommandContext } from './context.js';
import { openProfileClient } from '../client.js';
import { requireId, stringArg } from './docs.js';

export async function attachmentsInsert(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const documentId = requireId(args, args._positional as string | undefined);
  const baseRevision = requireBaseRevision(args);
  const anchor = requireAnchor(args);
  const file = requireString(args, 'file', 'an attachment file');
  const info = await inspectAssetFile(file);
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  await assertTargetRevision(client, ctx, documentId, baseRevision);
  const asset = await ensureAsset(ctx, client, ctx.layout, ctx.profile, info);
  const edits = [{ type: 'insert', ...anchor, blocks: [attachmentBlock({ asset })] }];
  const prepared = await prepareResourceEdits(ctx, client, documentId, baseRevision, edits);
  return finishPrepared(ctx, prepared, stringArg(args, 'out'));
}

/** Replaces an attachment's asset through set_attributes: identity and presentation stay
 * with the block; only the synced asset fields (assetId/filename/mimeType/size) change.
 * The block is verified locally so the command fails before uploading; the server still
 * validates the merged attributes when the edit is compiled. */
export async function attachmentsReplace(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const documentId = requireId(args, args._positional as string | undefined);
  const baseRevision = requireBaseRevision(args);
  const blockId = requireString(args, 'block-id', 'the target block id');
  const file = requireString(args, 'file', 'an attachment file');
  const info = await inspectAssetFile(file);
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  await assertTargetRevision(client, ctx, documentId, baseRevision);
  const block = await readBlock(client, ctx, documentId, blockId);
  requireBlockType(block, 'attachment');
  const asset = await ensureAsset(ctx, client, ctx.layout, ctx.profile, info);
  const edits = [{ type: 'set_attributes', blockId, attributes: attachmentAttributesPatch(block.attrs, asset) }];
  const prepared = await prepareResourceEdits(ctx, client, documentId, baseRevision, edits);
  return finishPrepared(ctx, prepared, stringArg(args, 'out'));
}
