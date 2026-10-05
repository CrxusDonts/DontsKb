import { describe, expect, it } from 'vitest';
import { createAssetStorageKey, isAssetStorageKey } from '../../../../../src/modules/assets/domain/asset-storage-key';

const workspaceId = '00000000-0000-4000-8000-000000000002';
const assetId = '00000000-0000-4000-8000-000000000011';
const root = `workspaces/${workspaceId}/assets/2026/09/07/${assetId}`;

describe('asset storage paths', () => {
  it.each([
    ['image/png', 'png'],
    ['image/jpeg', 'jpg'],
    ['image/gif', 'gif'],
    ['image/webp', 'webp'],
    ['application/pdf', 'pdf'],
    ['text/plain', 'txt'],
    ['text/html', 'html'],
    ['text/markdown', 'md'],
    ['text/csv', 'csv'],
    ['application/json', 'json'],
    ['application/zip', 'zip'],
  ] as const)('uses UTC upload date and the canonical extension for %s', (mimeType, extension) => {
    expect(
      createAssetStorageKey({ workspaceId, assetId, mimeType, createdAt: new Date('2026-09-08T00:30:00+08:00') }),
    ).toBe(`${root}/original.${extension}`);
  });

  it.each([
    assetId,
    `${root}/../original.png`,
    `/${root}/original.png`,
    `${root}/original.png\n`,
    `${root}/original.svg`,
    `${root}/original.PNG`,
    `${root}/original.png/extra`,
    `${root}/%2e%2e/original.png`,
    `${root}/original.png?x=1`,
    `${root}/original.png#x`,
    `${root.replace('/09/07/', '/02/30/')}/original.png`,
    `${root.replaceAll('/', '\\')}/original.png`,
  ])('rejects noncanonical key %j', key => {
    expect(isAssetStorageKey(key)).toBe(false);
  });
});
