import type { UserId, WorkspaceId } from '@dontskb/shared';

export const MAX_ASSET_SIZE_BYTES = 20 * 1024 * 1024;
export const MAX_HTML_ASSET_SIZE_BYTES = 5 * 1024 * 1024;

export const ALLOWED_ASSET_MIME_TYPES = [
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

export type AllowedAssetMimeType = (typeof ALLOWED_ASSET_MIME_TYPES)[number];

export type Asset = Readonly<{
  id: string;
  workspaceId: WorkspaceId;
  uploadedBy: UserId;
  filename: string;
  mimeType: AllowedAssetMimeType;
  size: number;
  sha256: string;
  storageKey: string;
  status: 'active';
  createdAt: Date;
}>;

export type AssetMetadata = Readonly<Pick<Asset, 'id' | 'filename' | 'mimeType' | 'size' | 'sha256' | 'createdAt'>>;

export class AssetNotFoundError extends Error {
  constructor(readonly assetId: string) {
    super(`Asset ${assetId} was not found.`);
  }
}

export class AssetTooLargeError extends Error {
  constructor(readonly maximumBytes = MAX_ASSET_SIZE_BYTES) {
    super(`Asset exceeds the ${maximumBytes} byte upload limit.`);
  }
}

export class UnsupportedAssetTypeError extends Error {
  constructor(readonly mimeType: string) {
    super(`Asset type ${mimeType || '(missing)'} is not supported.`);
  }
}

export class InvalidAssetContentError extends Error {
  constructor(detail: string) {
    super(detail);
  }
}

export class AssetFileRequiredError extends Error {
  constructor() {
    super('A multipart file field named "file" is required.');
  }
}

export class InvalidAssetIdError extends Error {
  constructor(readonly assetId: string) {
    super(`Asset id ${assetId} is invalid.`);
  }
}

const allowedMimeTypes = new Set<string>(ALLOWED_ASSET_MIME_TYPES);
const forbiddenFilenameExtensions = /\.(?:app|bat|cmd|com|dll|dmg|exe|html?|js|msi|ps1|sh|svg)$/i;

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((byte, index) => bytes[index] === byte);
}

function hasExpectedSignature(mimeType: AllowedAssetMimeType, bytes: Uint8Array): boolean {
  switch (mimeType) {
    case 'image/png':
      return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/jpeg':
      return startsWith(bytes, [0xff, 0xd8, 0xff]);
    case 'image/gif':
      return (
        startsWith(bytes, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
        startsWith(bytes, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
      );
    case 'image/webp':
      return startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes.slice(8), [0x57, 0x45, 0x42, 0x50]);
    case 'application/pdf':
      return startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]);
    case 'application/zip':
      return (
        startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
        startsWith(bytes, [0x50, 0x4b, 0x05, 0x06]) ||
        startsWith(bytes, [0x50, 0x4b, 0x07, 0x08])
      );
    // Text formats carry no magic number; validateTextContent is their content check.
    case 'text/html':
    case 'text/plain':
    case 'text/markdown':
    case 'text/csv':
    case 'application/json':
      return true;
    default: {
      const unhandled: never = mimeType;
      throw new Error(`Asset type ${String(unhandled)} was allowed without a content signature rule.`);
    }
  }
}

function validateTextContent(mimeType: AllowedAssetMimeType, bytes: Uint8Array): void {
  if (!mimeType.startsWith('text/') && mimeType !== 'application/json') return;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new InvalidAssetContentError('Text assets must contain valid UTF-8.');
  }
  if (mimeType === 'text/html') {
    if (text.trim().length === 0)
      throw new InvalidAssetContentError('HTML assets must contain non-empty UTF-8 content.');
    return;
  }
  const beginning = text.trimStart().slice(0, 128).toLowerCase();
  if (beginning.startsWith('<!doctype html') || beginning.startsWith('<html') || beginning.startsWith('<svg')) {
    throw new InvalidAssetContentError('Active HTML or SVG content is not allowed.');
  }
  if (mimeType === 'application/json') {
    try {
      JSON.parse(text);
    } catch {
      throw new InvalidAssetContentError('JSON assets must contain valid JSON.');
    }
  }
}

export function validateAssetUploadMetadata(input: { filename: string; mimeType: string; size: number }): {
  filename: string;
  mimeType: AllowedAssetMimeType;
} {
  const mimeType = input.mimeType.toLowerCase().trim();
  const maximumBytes = mimeType === 'text/html' ? MAX_HTML_ASSET_SIZE_BYTES : MAX_ASSET_SIZE_BYTES;
  if (input.size > maximumBytes) throw new AssetTooLargeError(maximumBytes);
  if (!Number.isSafeInteger(input.size) || input.size <= 0)
    throw new InvalidAssetContentError('Asset size must be a positive integer.');
  const filename = input.filename.replaceAll('\\', '/').split('/').at(-1)?.trim() ?? '';
  if (filename.length === 0 || filename.length > 255 || filename.includes('\0')) {
    throw new InvalidAssetContentError('Asset filename is invalid.');
  }
  const htmlFilename = /\.html?$/i.test(filename);
  if (
    (mimeType === 'text/html' && !htmlFilename) ||
    (forbiddenFilenameExtensions.test(filename) && !(mimeType === 'text/html' && htmlFilename))
  ) {
    throw new UnsupportedAssetTypeError(input.mimeType);
  }

  if (!allowedMimeTypes.has(mimeType)) throw new UnsupportedAssetTypeError(mimeType);
  const allowedMimeType = mimeType as AllowedAssetMimeType;
  return { filename, mimeType: allowedMimeType };
}

export function validateAssetUpload(input: { filename: string; mimeType: string; bytes: Uint8Array }): {
  filename: string;
  mimeType: AllowedAssetMimeType;
} {
  const { filename, mimeType: allowedMimeType } = validateAssetUploadMetadata({
    ...input,
    size: input.bytes.byteLength,
  });
  if (!hasExpectedSignature(allowedMimeType, input.bytes)) {
    throw new InvalidAssetContentError(`Asset bytes do not match ${allowedMimeType}.`);
  }
  validateTextContent(allowedMimeType, input.bytes);
  return { filename, mimeType: allowedMimeType };
}

export function assetObjectMimeType(mimeType: string): string {
  return mimeType === 'text/html' ? 'application/octet-stream' : mimeType;
}

export function toAssetMetadata(asset: Asset): AssetMetadata {
  return {
    id: asset.id,
    filename: asset.filename,
    mimeType: asset.mimeType,
    size: asset.size,
    sha256: asset.sha256,
    createdAt: asset.createdAt,
  };
}
