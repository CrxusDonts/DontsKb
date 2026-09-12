import { CliError } from '../errors.js';
import { SdkError } from '@dontskb/sdk';
import { say, type CommandResult } from '../output.js';
import { join } from 'node:path';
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
  writeBytes,
} from '../resources.js';
import { renderDiagram } from '../renderer.js';
import type { CommandContext } from './context.js';
import { openProfileClient } from '../client.js';
import { numberArg, requireId, stringArg } from './docs.js';

type Presentation = { widthPercent?: number; alignment?: 'left' | 'center' | 'right' };

function diagramAttrs(
  sourceAssetId: string,
  previewAssetId: string,
  title: string | undefined,
  presentation: Presentation,
): Record<string, unknown> {
  return { sourceAssetId, previewAssetId, ...(title === undefined ? {} : { title }), ...presentation };
}

/** Resolves the diagram pair from files (uploaded cache-first) or from already-known asset
 * ids. Both files are validated before anything is uploaded, and a preview failure reports
 * the known source id so the pair is never uploaded twice. */
async function resolveDiagramPair(
  ctx: CommandContext,
  client: Awaited<ReturnType<typeof openProfileClient>>['client'],
  args: Record<string, unknown>,
): Promise<{ sourceAssetId: string; previewAssetId: string }> {
  const sourceFile = stringArg(args, 'source');
  const previewFile = stringArg(args, 'preview');
  const sourceAssetId = stringArg(args, 'source-asset-id');
  const previewAssetId = stringArg(args, 'preview-asset-id');
  if ((sourceFile !== undefined) !== (previewFile !== undefined)) {
    throw new CliError(
      'usage',
      'Provide both --source and --preview, or both --source-asset-id and --preview-asset-id.',
    );
  }
  if ((sourceAssetId !== undefined) !== (previewAssetId !== undefined)) {
    throw new CliError(
      'usage',
      'Provide both --source-asset-id and --preview-asset-id, or upload files with --source and --preview.',
    );
  }
  if (sourceFile !== undefined && sourceAssetId !== undefined) {
    throw new CliError(
      'usage',
      'Provide either files (--source/--preview) or asset ids (--source-asset-id/--preview-asset-id), not both.',
    );
  }
  if (sourceAssetId !== undefined) return { sourceAssetId, previewAssetId: previewAssetId! };
  const sourceInfo = await inspectAssetFile(sourceFile!, { expect: 'diagram-source' });
  const previewInfo = await inspectAssetFile(previewFile!, { expect: 'diagram-preview' });
  const source = await ensureAsset(ctx, client, ctx.layout, ctx.profile, sourceInfo);
  try {
    const preview = await ensureAsset(ctx, client, ctx.layout, ctx.profile, previewInfo);
    return { sourceAssetId: source.id, previewAssetId: preview.id };
  } catch (error) {
    if (error instanceof SdkError && error.kind === 'unknown_outcome') {
      say(`The source asset ${source.id} is known and will be reused on retry.`);
      throw new CliError(
        'unknown_outcome',
        `The preview upload of ${previewInfo.filename} may or may not have succeeded.`,
        {
          retryable: true,
          extra: { sourceAssetId: source.id },
          nextAction:
            'Do not re-upload blindly. Check whether the preview asset exists, then retry with --source-asset-id/--preview-asset-id.',
        },
      );
    }
    throw error;
  }
}

export async function diagramsInsert(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const documentId = requireId(args, args._positional as string | undefined);
  const baseRevision = requireBaseRevision(args);
  const anchor = requireAnchor(args);
  const title = stringArg(args, 'title');
  const presentation = requirePresentation(args);
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  await assertTargetRevision(client, ctx, documentId, baseRevision);
  const pair = await resolveDiagramPair(ctx, client, args);
  const edits = [
    {
      type: 'insert',
      ...anchor,
      blocks: [{ type: 'diagram', attrs: diagramAttrs(pair.sourceAssetId, pair.previewAssetId, title, presentation) }],
    },
  ];
  const prepared = await prepareResourceEdits(ctx, client, documentId, baseRevision, edits);
  return finishPrepared(ctx, prepared, stringArg(args, 'out'));
}

export async function diagramsReplace(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const documentId = requireId(args, args._positional as string | undefined);
  const baseRevision = requireBaseRevision(args);
  const blockId = requireString(args, 'block-id', 'the target block id');
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  await assertTargetRevision(client, ctx, documentId, baseRevision);
  requireBlockType(await readBlock(client, ctx, documentId, blockId), 'diagram');
  const pair = await resolveDiagramPair(ctx, client, args);
  const edits = [
    { type: 'set_diagram', blockId, sourceAssetId: pair.sourceAssetId, previewAssetId: pair.previewAssetId },
  ];
  const prepared = await prepareResourceEdits(ctx, client, documentId, baseRevision, edits);
  return finishPrepared(ctx, prepared, stringArg(args, 'out'));
}

export async function diagramsUpdate(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const documentId = requireId(args, args._positional as string | undefined);
  const baseRevision = requireBaseRevision(args);
  const blockId = requireString(args, 'block-id', 'the target block id');
  const presentation = requirePresentation(args);
  const title = stringArg(args, 'title');
  if (title === undefined && presentation.widthPercent === undefined && presentation.alignment === undefined) {
    throw new CliError('usage', 'Provide at least one of --title, --width-percent or --alignment.');
  }
  const attributes = { ...(title === undefined ? {} : { title }), ...presentation };
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const edits = [{ type: 'set_attributes', blockId, attributes }];
  const prepared = await prepareResourceEdits(ctx, client, documentId, baseRevision, edits);
  return finishPrepared(ctx, prepared, stringArg(args, 'out'));
}

/** Reads a diagram block's asset references and downloads both files locally. */
export async function diagramsDownload(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const documentId = requireId(args, args._positional as string | undefined);
  const blockId = requireString(args, 'block-id', 'the diagram block id');
  const dir = stringArg(args, 'dir') ?? '.';
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const block = await readBlock(client, ctx, documentId, blockId);
  requireBlockType(block, 'diagram');
  const sourceAssetId = block.attrs.sourceAssetId;
  const previewAssetId = block.attrs.previewAssetId;
  if (typeof sourceAssetId !== 'string' || typeof previewAssetId !== 'string') {
    throw new CliError('usage', `Block ${blockId} has no complete diagram asset references.`);
  }
  const safeName = blockId.replace(/[^A-Za-z0-9._-]/g, '_');
  const sourcePath = join(dir, `${safeName}-source.xml`);
  const previewPath = join(dir, `${safeName}-preview.png`);
  const sourceBytes = await client.assets.download(sourceAssetId, { signal: ctx.signal });
  const previewBytes = await client.assets.download(previewAssetId, { signal: ctx.signal });
  await writeBytes(sourcePath, sourceBytes);
  await writeBytes(previewPath, previewBytes);
  return {
    data: {
      blockId,
      ...(block.attrs.title === undefined ? {} : { title: block.attrs.title }),
      source: { assetId: sourceAssetId, path: sourcePath, size: sourceBytes.byteLength },
      preview: { assetId: previewAssetId, path: previewPath, size: previewBytes.byteLength },
    },
    text: `Downloaded the diagram source and preview for block ${blockId}. Edit the XML locally, re-render, then replace source and preview together.`,
  };
}

/** Local-only rendering through the installed draw.io desktop app; one page per run. */
export async function diagramsRender(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const source = requireString(args, 'source', 'a diagram source file');
  const page = numberArg(args, 'page');
  const timeoutMs = numberArg(args, 'timeout-ms');
  const executable = stringArg(args, 'executable');
  const out = stringArg(args, 'out');
  const result = await renderDiagram({
    source,
    ...(out === undefined ? {} : { out }),
    ...(page === undefined ? {} : { page }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
    ...(executable === undefined ? {} : { executable }),
    signal: ctx.signal,
  });
  return {
    data: { output: result.output, page: result.page, executable: result.executable },
    text: `Rendered page ${result.page} of ${source} to ${result.output}. The source keeps all pages; visually verify the preview before submitting.`,
  };
}
