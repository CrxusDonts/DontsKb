import { CliError } from '../errors.js';
import type { CommandResult } from '../output.js';
import { ensureAsset, inspectAssetFile, registerAsset, writeBytes } from '../resources.js';
import type { CommandContext } from './context.js';
import { openProfileClient } from '../client.js';
import { requireId, stringArg } from './docs.js';

function positional(args: Record<string, unknown>, label: string): string {
  return requireId(args, args._positional as string | undefined, label);
}

export async function assetsUpload(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const file = positional(args, 'file path');
  const info = await inspectAssetFile(file);
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const knownId = stringArg(args, 'asset-id');
  if (knownId !== undefined) {
    // Register a possibly-already-uploaded asset: verify it exists before trusting the cache.
    const grants = await client.assets.access([knownId], { signal: ctx.signal });
    if (!grants.assets.some(grant => grant.id === knownId))
      throw new CliError('not_found', `Asset ${knownId} is not accessible for this account.`);
    await registerAsset(ctx.layout, ctx.profile, info, knownId);
    return {
      data: {
        id: knownId,
        filename: info.filename,
        mimeType: info.mimeType,
        size: info.size,
        sha256: info.sha256,
        registered: true,
      },
      text: `Registered known asset ${knownId} for ${info.filename}; later commands will reuse it instead of re-uploading.`,
    };
  }
  const asset = await ensureAsset(ctx, client, ctx.layout, ctx.profile, info);
  return {
    data: asset,
    text: `Asset ${asset.id} ready (${asset.mimeType}, ${asset.size} bytes). Uploads are cached per profile and reused by later commands.`,
  };
}

export async function assetsDownload(ctx: CommandContext, args: Record<string, unknown>): Promise<CommandResult> {
  const assetId = positional(args, 'asset id');
  const out = stringArg(args, 'out');
  if (out === undefined)
    throw new CliError('usage', '--out is required.', {
      nextAction: 'Usage: dontskb assets download <assetId> --out <file>',
    });
  const { client } = await openProfileClient(ctx.layout, ctx.profile, { timeoutMs: ctx.timeoutMs });
  const bytes = await client.assets.download(assetId, { signal: ctx.signal });
  await writeBytes(out, bytes);
  return { data: { assetId, path: out, size: bytes.byteLength }, text: `Wrote ${bytes.byteLength} bytes to ${out}.` };
}
