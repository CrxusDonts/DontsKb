import type { AllowedAssetMimeType } from './asset';

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const keyPattern = new RegExp(
  `^workspaces/${uuid}/assets/(\\d{4})/(0[1-9]|1[0-2])/(0[1-9]|[12]\\d|3[01])/${uuid}/original\\.(png|jpg|gif|webp|pdf|txt|md|csv|json|zip|html)$`,
);
const extensions = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/html': 'html',
  'text/markdown': 'md',
  'text/csv': 'csv',
  'application/json': 'json',
  'application/zip': 'zip',
} satisfies Record<AllowedAssetMimeType, string>;

export function isAssetStorageKey(key: unknown): key is string {
  if (typeof key !== 'string') return false;
  const match = keyPattern.exec(key);
  if (!match || match[0] !== key) return false;
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  const timestamp = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date;
}

export function createAssetStorageKey(input: {
  workspaceId: string;
  assetId: string;
  createdAt: Date;
  mimeType: AllowedAssetMimeType;
}): string {
  const date = input.createdAt.toISOString().slice(0, 10).replaceAll('-', '/');
  const key = `workspaces/${input.workspaceId}/assets/${date}/${input.assetId}/original.${extensions[input.mimeType]}`;
  if (!isAssetStorageKey(key)) throw new Error('Invalid asset storage key.');
  return key;
}
