import { getPlatform } from '../../../../platform/runtime';
import { assetAccess } from '../../../assets/asset-access';
import type { LoadedWorkspaceAsset } from '../workspace-types';

export const MAX_ASSET_PREVIEW_BYTES = 6 * 1024 * 1024;
export const MAX_TEXT_PREVIEW_CHARS = 262_144;
const CACHE_MAX_ENTRIES = 20;
const CACHE_MAX_BYTES = 24 * 1024 * 1024;

const verifiedAssetCache = new Map<string, Uint8Array>();
let verifiedAssetCacheBytes = 0;

function cacheOrigin(): string {
  try {
    return getPlatform().apiOrigin || '';
  } catch {
    return '';
  }
}

function assetCacheKey(asset: Pick<LoadedWorkspaceAsset, 'assetId' | 'size' | 'sha256'>): string {
  return `${cacheOrigin()}:${asset.assetId}:${asset.size}:${asset.sha256?.toLowerCase() ?? ''}`;
}

export function getCachedVerifiedAssetBytes(
  asset: Pick<LoadedWorkspaceAsset, 'assetId' | 'size' | 'sha256'>,
): Uint8Array | null {
  const key = assetCacheKey(asset);
  const existing = verifiedAssetCache.get(key);
  if (!existing) return null;
  verifiedAssetCache.delete(key);
  verifiedAssetCache.set(key, existing);
  return existing;
}

export function putCachedVerifiedAssetBytes(
  asset: Pick<LoadedWorkspaceAsset, 'assetId' | 'size' | 'sha256'>,
  bytes: Uint8Array,
): void {
  if (bytes.byteLength > CACHE_MAX_BYTES) return;
  const key = assetCacheKey(asset);
  const prev = verifiedAssetCache.get(key);
  if (prev) verifiedAssetCacheBytes -= prev.byteLength;
  verifiedAssetCache.delete(key);
  verifiedAssetCache.set(key, bytes);
  verifiedAssetCacheBytes += bytes.byteLength;
  while (verifiedAssetCache.size > CACHE_MAX_ENTRIES || verifiedAssetCacheBytes > CACHE_MAX_BYTES) {
    const oldestKey = verifiedAssetCache.keys().next().value;
    if (oldestKey === undefined) break;
    const removed = verifiedAssetCache.get(oldestKey);
    verifiedAssetCache.delete(oldestKey);
    if (removed) verifiedAssetCacheBytes -= removed.byteLength;
  }
}

export function clearVerifiedAssetCache(): void {
  verifiedAssetCache.clear();
  verifiedAssetCacheBytes = 0;
}

export type PreviewKind = 'html' | 'image' | 'svg' | 'markdown' | 'csv' | 'code' | 'binary';

function extensionOf(fileName: string): string {
  const clean = fileName.split('/').pop() ?? fileName;
  const index = clean.lastIndexOf('.');
  return index > 0 ? clean.slice(index + 1).toLowerCase() : '';
}

export function detectPreviewKind(fileName: string, contentType?: string | null): PreviewKind {
  const ext = extensionOf(fileName);
  const mime = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';

  if (ext === 'html' || ext === 'htm' || mime === 'text/html') return 'html';
  if (ext === 'svg' || mime === 'image/svg+xml') return 'svg';
  if (
    ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext) ||
    ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(mime)
  ) {
    return 'image';
  }
  if (ext === 'md' || ext === 'markdown' || mime === 'text/markdown') return 'markdown';
  if (ext === 'csv' || ext === 'tsv' || mime === 'text/csv' || mime === 'text/tab-separated-values') return 'csv';
  if (
    [
      'py',
      'js',
      'jsx',
      'ts',
      'tsx',
      'json',
      'yaml',
      'yml',
      'toml',
      'ini',
      'xml',
      'css',
      'scss',
      'less',
      'sql',
      'sh',
      'bash',
      'zsh',
      'txt',
      'log',
      'java',
      'go',
      'rs',
      'c',
      'cpp',
      'h',
      'rb',
      'php',
      'r',
      'graphql',
      'proto',
      'diff',
      'patch',
      'dockerfile',
      'makefile',
      'mermaid',
      'mmd',
    ].includes(ext) ||
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript' ||
    mime === 'application/x-yaml'
  ) {
    return 'code';
  }
  return 'binary';
}

export function supportsPreviewSourceToggle(fileName: string, contentType?: string | null): boolean {
  const kind = detectPreviewKind(fileName, contentType);
  return kind === 'html' || kind === 'svg' || kind === 'markdown' || kind === 'csv';
}

export function detectImageMimeFromBytes(bytes: Uint8Array): string | null {
  if (bytes.length >= 33) {
    const pngHeader = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82];
    if (pngHeader.every((value, index) => bytes[index] === value)) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const width = view.getUint32(16);
      const height = view.getUint32(20);
      if (width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 16_777_216) {
        return 'image/png';
      }
      return null;
    }
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'image/gif';
  }
  return null;
}

export function decodeUtf8Text(bytes: Uint8Array): string | null {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (text.includes('\0')) return null;
    return text;
  } catch {
    return null;
  }
}

export function truncatePreviewText(text: string, maxChars = MAX_TEXT_PREVIEW_CHARS): { slice: string; truncated: boolean } {
  if (text.length <= maxChars) return { slice: text, truncated: false };
  let end = maxChars;
  if (/[\uDC00-\uDFFF]/.test(text[end] ?? '')) end--;
  return { slice: text.slice(0, end), truncated: true };
}

export async function loadVerifiedAssetBytes(
  asset: LoadedWorkspaceAsset,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const cached = getCachedVerifiedAssetBytes(asset);
  if (cached) return cached;
  const scoped = assetAccess.scope(signal);
  const blob = await assetAccess.load(asset.assetId, scoped);
  if (blob.size > MAX_ASSET_PREVIEW_BYTES) {
    throw new Error('文件超过预览上限（6 MB），请下载原文件查看。');
  }
  if (asset.size > 0 && blob.size !== asset.size) {
    throw new Error('文件大小与记录不一致，请重试加载。');
  }
  const buffer = await blob.arrayBuffer();
  scoped.throwIfAborted();
  if (asset.sha256 && /^[0-9a-f]{64}$/i.test(asset.sha256)) {
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    const hash = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
    if (hash !== asset.sha256.toLowerCase()) {
      throw new Error('文件校验未通过，请重试加载。');
    }
  }
  scoped.throwIfAborted();
  const bytes = new Uint8Array(buffer);
  putCachedVerifiedAssetBytes(asset, bytes);
  return bytes;
}

export function triggerBytesDownload(bytes: Uint8Array, fileName: string) {
  const safeName = (fileName.split('/').pop() || 'download').replace(/[\x00-\x1f/\\]/g, '_');
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer], { type: 'application/octet-stream' }));
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = safeName;
    anchor.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function downloadAssetById(asset: LoadedWorkspaceAsset, signal?: AbortSignal) {
  const scoped = assetAccess.scope(signal);
  const blob = await assetAccess.load(asset.assetId, scoped);
  const safeName = (asset.fileName.split('/').pop() || 'download').replace(/[\x00-\x1f/\\]/g, '_');
  const url = URL.createObjectURL(new Blob([await blob.arrayBuffer()], { type: 'application/octet-stream' }));
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = safeName;
    anchor.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
