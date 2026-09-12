import { imageBlock } from '@dontskb/sdk';
import { CliError } from '../errors.js';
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
  requirePresentation,
  requireString,
} from '../resources.js';
import type { CommandContext } from './context.js';
import { openProfileClient } from '../client.js';
import { requireId, stringArg } from './docs.js';

export async function imagesInsert(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const documentId = requireId(args, args._positional as string | undefined);
  const baseRevision = requireBaseRevision(args);
  const anchor = requireAnchor(args);
  const file = requireString(args, 'file', 'an image file');
  const alt = stringArg(args, 'alt');
  const presentation = requirePresentation(args);
  const info = await inspectAssetFile(file, { expect: 'image' });
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  await assertTargetRevision(client, ctx, documentId, baseRevision);
  const asset = await ensureAsset(ctx, client, ctx.layout, ctx.profile, info);
  const edits = [
    {
      type: 'insert',
      ...anchor,
      blocks: [imageBlock({ asset, ...(alt === undefined ? {} : { alt }), ...presentation })],
    },
  ];
  const prepared = await prepareResourceEdits(ctx, client, documentId, baseRevision, edits);
  return finishPrepared(ctx, prepared, stringArg(args, 'out'));
}

export async function imagesReplace(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const documentId = requireId(args, args._positional as string | undefined);
  const baseRevision = requireBaseRevision(args);
  const blockId = requireString(args, 'block-id', 'the target block id');
  const file = requireString(args, 'file', 'an image file');
  const info = await inspectAssetFile(file, { expect: 'image' });
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  await assertTargetRevision(client, ctx, documentId, baseRevision);
  requireBlockType(await readBlock(client, ctx, documentId, blockId), 'assetImage');
  const asset = await ensureAsset(ctx, client, ctx.layout, ctx.profile, info);
  const edits = [{ type: 'set_image', blockId, assetId: asset.id }];
  const prepared = await prepareResourceEdits(ctx, client, documentId, baseRevision, edits);
  return finishPrepared(ctx, prepared, stringArg(args, 'out'));
}

export async function imagesUpdate(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const documentId = requireId(args, args._positional as string | undefined);
  const baseRevision = requireBaseRevision(args);
  const blockId = requireString(args, 'block-id', 'the target block id');
  const presentation = requirePresentation(args);
  const alt = stringArg(args, 'alt');
  if (alt === undefined && presentation.widthPercent === undefined && presentation.alignment === undefined) {
    throw new CliError('usage', 'Provide at least one of --alt, --width-percent or --alignment.');
  }
  const attributes = { ...(alt === undefined ? {} : { alt }), ...presentation };
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const edits = [{ type: 'set_attributes', blockId, attributes }];
  const prepared = await prepareResourceEdits(ctx, client, documentId, baseRevision, edits);
  return finishPrepared(ctx, prepared, stringArg(args, 'out'));
}
