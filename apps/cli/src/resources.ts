import { createHash } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { SdkError, type AssetMetadata, type DontsKbClient, type PreparedChange } from '@dontskb/sdk';
import { CliError } from './errors.js';
import { ensureOutputDir, readJsonFile, writeJsonAtomic } from './files.js';
import type { Layout } from './paths.js';
import { say, type CommandResult } from './output.js';
import type { CommandContext } from './commands/context.js';
import { SESSION_LOCK_OPTIONS, withFileLock } from './session-store.js';
import { numberArg, stringArg } from './commands/docs.js';
import { preparedSummary } from './presentation.js';

export const MAX_ASSET_BYTES = 20 * 1024 * 1024;
export const ALLOWED_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
  'text/html',
  'text/markdown',
  'text/csv',
  'application/json',
  'application/zip',
] as const;

const TEXT_EXTENSIONS = new Map<string, string>([
  ['.html', 'text/html'],
  ['.htm', 'text/html'],
  ['.md', 'text/markdown'],
  ['.markdown', 'text/markdown'],
  ['.csv', 'text/csv'],
  ['.json', 'application/json'],
]);

const FORBIDDEN_EXTENSIONS = /\.(?:app|bat|cmd|com|dll|dmg|exe|js|msi|ps1|sh|svg)$/i;

export type InspectedFile = {
  path: string;
  filename: string;
  mimeType: string;
  size: number;
  sha256: string;
  bytes: Uint8Array;
};
export type ExpectKind = 'image' | 'diagram-source' | 'diagram-preview' | 'html' | 'any';

function extensionOf(filename: string): string {
  const index = filename.lastIndexOf('.');
  return index === -1 ? '' : filename.slice(index).toLowerCase();
}

function undetectable(filename: string): CliError {
  return new CliError(
    'usage',
    `Cannot detect a supported MIME type for ${filename}. Supported: ${ALLOWED_MIME_TYPES.join(', ')}.`,
  );
}

/** Binary formats are identified by magic bytes (never by extension); text formats
 * fall back to the file extension. Signatures and content rules mirror the server's
 * domain validation (apps/api assets domain) so local rejection matches remote. */
function detectMimeType(bytes: Uint8Array, filename: string): string {
  const starts = (prefix: number[], at = 0) => prefix.every((byte, index) => bytes[at + index] === byte);
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts([0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) || starts([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])) return 'image/gif';
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  if (starts([0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf';
  if (starts([0x50, 0x4b, 0x03, 0x04]) || starts([0x50, 0x4b, 0x05, 0x06]) || starts([0x50, 0x4b, 0x07, 0x08]))
    return 'application/zip';
  if (!bytes.includes(0)) {
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw undetectable(filename);
    }
    const mimeType = TEXT_EXTENSIONS.get(extensionOf(filename)) ?? 'text/plain';
    if (mimeType === 'text/html') {
      if (bytes.length > 5 * 1024 * 1024) throw new CliError('usage', 'HTML exceeds the 5 MiB limit.');
      if (!text.trim()) throw undetectable(filename);
      return mimeType;
    }
    const beginning = text.trimStart().slice(0, 128).toLowerCase();
    if (beginning.startsWith('<!doctype html') || beginning.startsWith('<html') || beginning.startsWith('<svg')) {
      throw undetectable(filename);
    }
    if (mimeType === 'application/json') {
      try {
        JSON.parse(text);
      } catch {
        throw new CliError('usage', `${filename} does not contain valid JSON.`);
      }
    }
    return mimeType;
  }
  throw undetectable(filename);
}

const EXPECTATIONS: Record<Exclude<ExpectKind, 'any'>, { test: (mimeType: string) => boolean; wanted: string }> = {
  html: { test: mimeType => mimeType === 'text/html', wanted: 'a UTF-8 .html or .htm file' },
  image: { test: mimeType => mimeType.startsWith('image/'), wanted: 'an image (png, jpeg, gif, webp)' },
  'diagram-source': { test: mimeType => mimeType === 'text/plain', wanted: 'a text/plain Draw.io source' },
  'diagram-preview': { test: mimeType => mimeType === 'image/png', wanted: 'an image/png preview' },
};

/** Reads and validates a local file before anything is uploaded: size, MIME type and kind. */
export async function inspectAssetFile(path: string, options: { expect?: ExpectKind } = {}): Promise<InspectedFile> {
  let size: number;
  try {
    size = (await stat(path)).size;
  } catch {
    throw new CliError('usage', `Cannot read file: ${path}`);
  }
  if (size === 0) throw new CliError('usage', `File is empty: ${path}`);
  if (size > MAX_ASSET_BYTES)
    throw new CliError(
      'usage',
      `File exceeds the ${Math.floor(MAX_ASSET_BYTES / 1024 / 1024)} MiB asset limit: ${path}`,
    );
  if (/\.html?$/i.test(path) && size > 5 * 1024 * 1024) throw new CliError('usage', 'HTML exceeds the 5 MiB limit.');
  const bytes = new Uint8Array(await readFile(path));
  const filename = basename(path);
  if (FORBIDDEN_EXTENSIONS.test(filename)) throw undetectable(filename);
  const mimeType = detectMimeType(bytes, filename);
  if (/\.html?$/i.test(filename) && mimeType !== 'text/html') throw undetectable(filename);
  const expect = options.expect ?? 'any';
  if (expect !== 'any' && !EXPECTATIONS[expect].test(mimeType)) {
    throw new CliError('usage', `${filename} is ${mimeType}, but this target requires ${EXPECTATIONS[expect].wanted}.`);
  }
  return { path, filename, mimeType, size, sha256: createHash('sha256').update(bytes).digest('hex'), bytes };
}

export type AssetCache = { version: 1; entries: Record<string, AssetMetadata & { cachedAt: string }> };

export function assetCachePath(layout: Layout, profile: string): string {
  return join(layout.profile(profile).dir, 'asset-cache.json');
}

function cacheKey(info: { sha256: string; size: number; mimeType: string }): string {
  return `${info.sha256}:${info.size}:${info.mimeType}`;
}

export async function readAssetCache(layout: Layout, profile: string): Promise<AssetCache> {
  try {
    const cache = await readJsonFile<AssetCache>(assetCachePath(layout, profile));
    if (cache && cache.version === 1 && cache.entries && typeof cache.entries === 'object') return cache;
  } catch {
    say('Warning: the asset cache is unreadable; treating it as empty.');
  }
  return { version: 1, entries: {} };
}

/** Records a known asset so later commands reuse it instead of re-uploading. */
export async function registerAsset(
  layout: Layout,
  profile: string,
  info: { filename: string; mimeType: string; size: number; sha256: string },
  assetId: string,
): Promise<void> {
  try {
    const file = assetCachePath(layout, profile);
    await withFileLock(file, SESSION_LOCK_OPTIONS, async () => {
      const cache = await readAssetCache(layout, profile);
      cache.entries[cacheKey(info)] = {
        id: assetId,
        filename: info.filename,
        mimeType: info.mimeType,
        size: info.size,
        sha256: info.sha256,
        createdAt: new Date().toISOString(),
        cachedAt: new Date().toISOString(),
      };
      await writeJsonAtomic(file, cache);
    });
  } catch (error) {
    say(`Warning: could not update the asset cache (${error instanceof Error ? error.message : String(error)}).`);
  }
}

async function evictAsset(layout: Layout, profile: string, info: InspectedFile, expectedId: string): Promise<void> {
  const file = assetCachePath(layout, profile);
  await withFileLock(file, SESSION_LOCK_OPTIONS, async () => {
    const cache = await readAssetCache(layout, profile);
    const key = cacheKey(info);
    if (cache.entries[key]?.id === expectedId) {
      delete cache.entries[key];
      await writeJsonAtomic(file, cache);
    }
  });
}

/** Cache-first upload. Uploads with unknown outcome are never cached and never retried
 * blindly; the error explains how to register a known asset id instead. */
export async function ensureAsset(
  ctx: CommandContext,
  client: DontsKbClient,
  layout: Layout,
  profile: string,
  info: InspectedFile,
): Promise<AssetMetadata> {
  const cache = await readAssetCache(layout, profile).catch((): AssetCache => ({ version: 1, entries: {} }));
  const hit = cache.entries[cacheKey(info)];
  if (hit) {
    try {
      const grants = await client.assets.access([hit.id], { signal: ctx.signal });
      if (grants.assets.some(asset => asset.id === hit.id)) {
        return {
          id: hit.id,
          filename: hit.filename,
          mimeType: hit.mimeType,
          size: hit.size,
          sha256: hit.sha256,
          createdAt: hit.createdAt,
        };
      }
      await evictAsset(layout, profile, info, hit.id);
    } catch (error) {
      if (!(error instanceof SdkError && error.code === 'ASSET_NOT_FOUND')) throw error;
      await evictAsset(layout, profile, info, hit.id);
    }
  }
  try {
    const asset = await client.assets.upload(
      { filename: info.filename, mimeType: info.mimeType, bytes: info.bytes },
      { signal: ctx.signal },
    );
    await registerAsset(layout, profile, info, asset.id);
    return asset;
  } catch (error) {
    if (error instanceof SdkError && error.kind === 'unknown_outcome') {
      throw new CliError('unknown_outcome', `The upload of ${info.filename} may or may not have succeeded.`, {
        retryable: true,
        nextAction:
          'Do not re-upload blindly. Check whether the asset exists, then register it with: dontskb assets upload <file> --asset-id <id>',
      });
    }
    throw error;
  }
}

/** Verifies the document exists at the expected revision before anything is uploaded. */
export async function assertTargetRevision(
  client: DontsKbClient,
  ctx: CommandContext,
  documentId: string,
  baseRevision: number,
): Promise<void> {
  const document = await client.documents.get(documentId, { signal: ctx.signal });
  if (document.revision !== baseRevision) {
    throw new CliError(
      'conflict',
      `Document is at revision ${document.revision}, but the change targets revision ${baseRevision}.`,
      {
        extra: { documentId, currentRevision: document.revision, baseRevision },
        nextAction: 'Re-read the document and prepare against the current revision.',
      },
    );
  }
}

export type BlockSummary = { blockId: string; type: string; attrs: Record<string, unknown> };

export async function readBlock(
  client: DontsKbClient,
  ctx: CommandContext,
  documentId: string,
  blockId: string,
): Promise<BlockSummary> {
  const page = await client.documents.read(documentId, { view: 'blocks', blockId }, { signal: ctx.signal });
  const item = (page.items ?? []).find(entry => entry.blockId === blockId);
  if (!item) throw new CliError('not_found', `Block ${blockId} was not found in document ${documentId}.`);
  const block = item.block as { type?: unknown; attrs?: unknown };
  return {
    blockId,
    type: typeof block.type === 'string' ? block.type : 'unknown',
    attrs:
      block.attrs && typeof block.attrs === 'object' && !Array.isArray(block.attrs)
        ? (block.attrs as Record<string, unknown>)
        : {},
  };
}

export function requireBlockType(
  block: BlockSummary,
  expected: 'assetImage' | 'diagram' | 'attachment' | 'htmlEmbed',
): void {
  if (block.type === expected) return;
  const label =
    expected === 'assetImage'
      ? 'an image block'
      : expected === 'htmlEmbed'
        ? 'an HTML block'
        : expected === 'attachment'
          ? 'an attachment block'
          : 'a diagram block';
  throw new CliError('usage', `Block ${block.blockId} is a ${block.type} block, not ${label}.`);
}

export function requireBaseRevision(args: Record<string, unknown>): number {
  const value = numberArg(args, 'base-revision');
  if (value === undefined) throw new CliError('usage', '--base-revision is required.');
  return value;
}

export function requireString(args: Record<string, unknown>, flag: string, label: string): string {
  const value = stringArg(args, flag);
  if (value === undefined) throw new CliError('usage', `${label} is required (--${flag}).`);
  return value;
}

export function requireAnchor(args: Record<string, unknown>): {
  afterBlockId?: string;
  beforeBlockId?: string;
  parentBlockId?: string;
  at?: 'start' | 'end';
} {
  const after = stringArg(args, 'after-block-id');
  const before = stringArg(args, 'before-block-id');
  const parent = stringArg(args, 'parent-block-id');
  const at = stringArg(args, 'at');
  const anchors = [after, before, parent].filter(value => value !== undefined);
  if (anchors.length > 1)
    throw new CliError('usage', 'Provide only one of --after-block-id, --before-block-id or --parent-block-id.');
  if (at !== undefined && at !== 'start' && at !== 'end')
    throw new CliError('usage', `Invalid --at: ${at} (start, end).`);
  if (at !== undefined && anchors.length > 0 && parent === undefined)
    throw new CliError(
      'usage',
      '--at applies to --parent-block-id or the page root, not to --after-block-id/--before-block-id.',
    );
  if (anchors.length === 0 && at === undefined) {
    throw new CliError(
      'usage',
      'Provide a location: --after-block-id <id>, --before-block-id <id>, or --parent-block-id <id> (optionally with --at start|end).',
      {
        nextAction: 'Read the document with --view outline to pick a block id.',
      },
    );
  }
  return {
    ...(after === undefined ? {} : { afterBlockId: after }),
    ...(before === undefined ? {} : { beforeBlockId: before }),
    ...(parent === undefined ? {} : { parentBlockId: parent }),
    ...(at === undefined ? {} : { at: at as 'start' | 'end' }),
  };
}

export function requirePresentation(args: Record<string, unknown>): {
  widthPercent?: number;
  alignment?: 'left' | 'center' | 'right';
} {
  const widthPercent = numberArg(args, 'width-percent');
  if (widthPercent !== undefined && (widthPercent < 20 || widthPercent > 100))
    throw new CliError('usage', '--width-percent must be between 20 and 100.');
  const alignment = stringArg(args, 'alignment');
  if (alignment !== undefined && !['left', 'center', 'right'].includes(alignment))
    throw new CliError('usage', `Invalid --alignment: ${alignment} (left, center, right).`);
  return {
    ...(widthPercent === undefined ? {} : { widthPercent }),
    ...(alignment === undefined ? {} : { alignment: alignment as 'left' | 'center' | 'right' }),
  };
}

/** Compiles intent edits against the server snapshot and freezes the resulting change locally. */
export async function prepareResourceEdits(
  ctx: CommandContext,
  client: DontsKbClient,
  documentId: string,
  baseRevision: number,
  edits: unknown[],
): Promise<PreparedChange> {
  const compiled = await client.documents.compile(
    documentId,
    { baseRevision, edits: edits as never },
    { signal: ctx.signal },
  );
  if (compiled.warnings.length > 0) say(`Compile warnings: ${JSON.stringify(compiled.warnings)}`);
  return client.changes.prepare({ documentId, baseRevision, operations: compiled.operations as never });
}

export async function finishPrepared(
  ctx: CommandContext,
  prepared: PreparedChange,
  out: string | undefined,
): Promise<CommandResult> {
  if (out !== undefined) await writeJsonAtomic(out, prepared);
  return {
    data:
      out !== undefined && !ctx.verbose
        ? preparedSummary(prepared, out)
        : { ...prepared, webUrl: preparedSummary(prepared).webUrl },
    text: `Prepared ${prepared.request.operations.length} operation(s) against revision ${prepared.request.baseRevision}. Nothing was written yet.${out ? ` Written to ${out}.` : ''} Review it, then run: dontskb changes preview --file <prepared.json>`,
  };
}

export async function writeBytes(file: string, bytes: Uint8Array): Promise<void> {
  await ensureOutputDir(dirname(file));
  await writeFile(file, bytes, { mode: 0o600 });
}
