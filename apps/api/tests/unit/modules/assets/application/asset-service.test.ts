import { MemoryAssetUploads } from '../../../../support/asset-upload-memory';
import { describe, expect, it } from 'vitest';

import type { ActorContext, WorkspaceId } from '@dontskb/shared';

import {
  ALLOWED_ASSET_MIME_TYPES,
  AssetNotFoundError,
  AssetTooLargeError,
  InvalidAssetContentError,
  MAX_ASSET_SIZE_BYTES,
  UnsupportedAssetTypeError,
  type Asset,
} from '../../../../../src/modules/assets/domain/asset';
import type { AssetRepository } from '../../../../../src/modules/assets/domain/asset-repository';
import type { AssetStorage } from '../../../../../src/modules/assets/domain/asset-storage';
import { AssetService } from '../../../../../src/modules/assets/application/asset-service';

const actor = {
  userId: '00000000-0000-4000-8000-000000000001' as never,
  workspaceId: '00000000-0000-4000-8000-000000000002' as never,
} satisfies ActorContext;
const otherWorkspaceId = '00000000-0000-4000-8000-000000000003' as WorkspaceId;
const assetId = '00000000-0000-4000-8000-000000000010';
const storageKey = `workspaces/${actor.workspaceId}/assets/2026/09/05/${assetId}/original.png`;
const now = new Date('2026-09-05T00:00:00.000Z');
const pngBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

class FakeAssetRepository implements AssetRepository {
  readonly assets = new Map<string, Asset>();

  async save(asset: Asset): Promise<void> {
    this.assets.set(asset.id, asset);
  }

  async findById(workspaceId: WorkspaceId, id: string): Promise<Asset | null> {
    const asset = this.assets.get(id);
    return asset?.workspaceId === workspaceId ? asset : null;
  }
}

class FakeAssetStorage implements AssetStorage {
  readonly files = new Map<string, Uint8Array>();
  failNextPut = false;

  async remove(key: string) {
    this.files.delete(key);
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    if (this.failNextPut) {
      this.failNextPut = false;
      throw new Error('disk unavailable');
    }
    this.files.set(key, Uint8Array.from(bytes));
  }

  async read(key: string): Promise<Uint8Array> {
    const bytes = this.files.get(key);
    if (bytes === undefined) throw new Error('missing file');
    return Uint8Array.from(bytes);
  }
}

function createService() {
  const repository = new FakeAssetRepository();
  const storage = new FakeAssetStorage();
  const generated = [assetId];
  const service = new AssetService(repository, storage, {
    uploads: new MemoryAssetUploads(repository, () => now),
    createId: () => generated.shift() ?? 'unexpected-id',
    now: () => now,
  });
  return { repository, service, storage };
}

describe('AssetService', () => {
  it('publishes only storage origins needed to exclude private HTML runtime resources', () => {
    const { repository, storage } = createService();
    const configured = Object.assign(storage, { htmlExcludedOrigins: ['https://objects.example.test'] as const });
    const service = new AssetService(repository, configured, { uploads: new MemoryAssetUploads(repository) });
    expect(service.config()).toEqual({ directUpload: false, htmlExcludedOrigins: ['https://objects.example.test'] });
  });
  it('preserves exact HTML bytes including UTF-8 BOM and scripts', async () => {
    const { service, storage } = createService();
    const bytes = new TextEncoder().encode('\uFEFF<!doctype html><script>console.log("中文")</script>');
    const uploaded = await service.upload(actor, { filename: 'report.HTM', mimeType: 'text/html', bytes });
    expect(uploaded).toMatchObject({ filename: 'report.HTM', mimeType: 'text/html', size: bytes.length });
    expect([...storage.files.keys()][0]).toMatch(/original\.html$/);
    expect((await service.download(actor, uploaded.id)).bytes).toEqual(bytes);
  });

  it.each([
    ['wrong.txt', 'text/html', new TextEncoder().encode('<div>html</div>'), UnsupportedAssetTypeError],
    ['script.js', 'text/html', new TextEncoder().encode('<script>1</script>'), UnsupportedAssetTypeError],
    ['image.svg', 'text/html', new TextEncoder().encode('<svg/>'), UnsupportedAssetTypeError],
    ['empty.html', 'text/html', new TextEncoder().encode(' \n '), InvalidAssetContentError],
    ['invalid.html', 'text/html', Uint8Array.of(0xff), InvalidAssetContentError],
    ['large.html', 'text/html', new Uint8Array(5 * 1024 * 1024 + 1), AssetTooLargeError],
  ] as const)('rejects invalid HTML %s before storing bytes', async (filename, mimeType, bytes, error) => {
    const { service, storage, repository } = createService();
    await expect(service.upload(actor, { filename, mimeType, bytes })).rejects.toBeInstanceOf(error);
    expect(storage.files.size).toBe(0);
    expect(repository.assets.size).toBe(0);
  });

  it('accepts HTML at exactly 5 MiB', async () => {
    const { service } = createService();
    await expect(
      service.upload(actor, {
        filename: 'limit.html',
        mimeType: 'text/html',
        bytes: new TextEncoder().encode('x'.repeat(5 * 1024 * 1024)),
      }),
    ).resolves.toMatchObject({ size: 5 * 1024 * 1024 });
  });
  it('persists immutable metadata only after writing the exact binary bytes', async () => {
    const { repository, service, storage } = createService();

    const uploaded = await service.upload(actor, {
      filename: 'diagram.png',
      mimeType: 'image/png',
      bytes: pngBytes,
    });

    expect(storage.files.get(storageKey)).toEqual(pngBytes);
    expect(repository.assets.get(assetId)).toEqual({
      id: assetId,
      workspaceId: actor.workspaceId,
      uploadedBy: actor.userId,
      filename: 'diagram.png',
      mimeType: 'image/png',
      size: pngBytes.byteLength,
      sha256: '7f47b756761a46e6d4a4d96f0d8a4448f8449235009d1f3ad1493f5c773c19e8',
      storageKey,
      status: 'active',
      createdAt: now,
    });
    expect(uploaded).toEqual({
      id: assetId,
      filename: 'diagram.png',
      mimeType: 'image/png',
      size: pngBytes.byteLength,
      sha256: '7f47b756761a46e6d4a4d96f0d8a4448f8449235009d1f3ad1493f5c773c19e8',
      createdAt: now,
    });
    expect(uploaded).not.toHaveProperty('storageKey');
  });

  it('does not persist metadata when binary storage fails', async () => {
    const { repository, service, storage } = createService();
    storage.failNextPut = true;

    await expect(
      service.upload(actor, {
        filename: 'diagram.png',
        mimeType: 'image/png',
        bytes: pngBytes,
      }),
    ).rejects.toThrow('disk unavailable');
    expect(repository.assets.size).toBe(0);
  });

  it('reads metadata and bytes only within the actor workspace', async () => {
    const { repository, service, storage } = createService();
    const uploaded = await service.upload(actor, {
      filename: 'diagram.png',
      mimeType: 'image/png',
      bytes: pngBytes,
    });

    await expect(service.get(actor, uploaded.id)).resolves.toEqual(uploaded);
    await expect(service.download(actor, uploaded.id)).resolves.toEqual({ asset: uploaded, bytes: pngBytes });
    await expect(service.download({ ...actor, workspaceId: otherWorkspaceId }, uploaded.id)).rejects.toBeInstanceOf(
      AssetNotFoundError,
    );
    expect(repository.assets.size).toBe(1);
    expect(storage.files.size).toBe(1);
  });

  it('rejects a file larger than 20 MiB before storing it', async () => {
    const { repository, service, storage } = createService();

    await expect(
      service.upload(actor, {
        filename: 'large.png',
        mimeType: 'image/png',
        bytes: new Uint8Array(MAX_ASSET_SIZE_BYTES + 1),
      }),
    ).rejects.toBeInstanceOf(AssetTooLargeError);
    expect(repository.assets.size).toBe(0);
    expect(storage.files.size).toBe(0);
  });

  it('rejects disallowed active-content MIME types before storing them', async () => {
    const { service, storage } = createService();

    await expect(
      service.upload(actor, {
        filename: 'payload.svg',
        mimeType: 'image/svg+xml',
        bytes: new TextEncoder().encode('<svg></svg>'),
      }),
    ).rejects.toBeInstanceOf(UnsupportedAssetTypeError);
    expect(storage.files.size).toBe(0);
  });

  it('rejects an image whose bytes do not match its declared MIME type', async () => {
    const { service, storage } = createService();

    await expect(
      service.upload(actor, {
        filename: 'fake.png',
        mimeType: 'image/png',
        bytes: new TextEncoder().encode('<html>not an image</html>'),
      }),
    ).rejects.toBeInstanceOf(InvalidAssetContentError);
    expect(storage.files.size).toBe(0);
  });

  const approvedTypeSamples = [
    ['photo.png', 'image/png', pngBytes],
    ['photo.jpg', 'image/jpeg', Uint8Array.from([0xff, 0xd8, 0xff, 1])],
    ['animation.gif', 'image/gif', new TextEncoder().encode('GIF89a!')],
    ['photo.webp', 'image/webp', new TextEncoder().encode('RIFF0000WEBP')],
    ['notes.pdf', 'application/pdf', new TextEncoder().encode('%PDF-1.7')],
    ['report.html', 'text/html', new TextEncoder().encode('<button onclick="alert(1)">运行</button>')],
    ['notes.txt', 'text/plain', new TextEncoder().encode('plain notes')],
    ['notes.md', 'text/markdown', new TextEncoder().encode('# Notes')],
    ['notes.csv', 'text/csv', new TextEncoder().encode('name,value')],
    ['notes.json', 'application/json', new TextEncoder().encode('{"ready":true}')],
    ['archive.zip', 'application/zip', Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 1])],
  ] as const;

  it.each(approvedTypeSamples)('accepts the approved %s file type', async (filename, mimeType, bytes) => {
    const { service } = createService();

    await expect(service.upload(actor, { filename, mimeType, bytes })).resolves.toMatchObject({
      filename,
      mimeType,
      size: bytes.byteLength,
    });
  });

  it('keeps a content sample for every approved MIME type', () => {
    expect(approvedTypeSamples.map(([, mimeType]) => mimeType).sort()).toEqual([...ALLOWED_ASSET_MIME_TYPES].sort());
  });

  it('rejects active HTML disguised as an allowed text attachment', async () => {
    const { service } = createService();

    await expect(
      service.upload(actor, {
        filename: 'unsafe.txt',
        mimeType: 'text/plain',
        bytes: new TextEncoder().encode('<!doctype html><html></html>'),
      }),
    ).rejects.toBeInstanceOf(InvalidAssetContentError);
  });
});
