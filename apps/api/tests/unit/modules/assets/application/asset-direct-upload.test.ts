import { MemoryAssetUploads } from '../../../../support/asset-upload-memory';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { ActorContext } from '@dontskb/shared';
import { AssetService } from '../../../../../src/modules/assets/application/asset-service';
import {
  AssetNotFoundError,
  AssetTooLargeError,
  InvalidAssetContentError,
  MAX_ASSET_SIZE_BYTES,
  UnsupportedAssetTypeError,
  type Asset,
} from '../../../../../src/modules/assets/domain/asset';

const actor = { userId: randomUUID(), workspaceId: randomUUID() } as ActorContext;
const bytes = new TextEncoder().encode('hello');
function setup(initialNow = new Date('2026-09-06T00:00:00Z')) {
  const active = new Map<string, Asset>();
  const files = new Map<string, Uint8Array>();
  let now = initialNow;
  const repository = {
    async save(asset: Asset) {
      active.set(asset.id, asset);
    },
    async findById(workspaceId: string, id: string) {
      const asset = active.get(id);
      return asset?.workspaceId === workspaceId ? asset : null;
    },
  };
  const uploads = new MemoryAssetUploads(repository, () => now);
  const pending = uploads.pending;
  const storage = {
    async remove(key: string) {
      files.delete(key);
    },
    async put(key: string, data: Uint8Array) {
      files.set(key, data);
    },
    async read(key: string) {
      return files.get(key)!;
    },
    direct: {
      async signUpload() {
        return {
          url: 'https://s3.example.test/upload',
          headers: { 'Content-Type': 'text/plain', 'If-None-Match': '*' },
        };
      },
      async signRead() {
        return 'https://s3.example.test/read';
      },
      async inspect(key: string) {
        const data = files.get(key);
        return data ? { size: data.length, mimeType: 'text/plain', etag: 'etag' } : null;
      },
      async read(key: string) {
        return files.get(key)!;
      },
      async remove(key: string) {
        files.delete(key);
      },
    },
  };
  const service = new AssetService(repository, storage, { uploads, now: () => now });
  const initiate = () =>
    service.initiateUpload(actor, { filename: 'hello.txt', mimeType: 'text/plain', size: bytes.length });
  return {
    service,
    storage,
    pending,
    files,
    active,
    initiate,
    advance: (milliseconds = 700_000) => {
      now = new Date(now.getTime() + milliseconds);
    },
  };
}

describe('direct upload lifecycle', () => {
  it('confirms HTML from safe object metadata and returns only the private content path', async () => {
    const { service, storage, pending, files, active } = setup();
    const html = new TextEncoder().encode('<button onclick="1">原始内容</button>');
    const grant = await service.initiateUpload(actor, {
      filename: 'report.html',
      mimeType: 'text/html',
      size: html.length,
    });
    const key = pending.get(grant.assetId)!.storageKey;
    files.set(key, html);
    storage.direct.inspect = async () => ({
      size: html.length,
      mimeType: 'application/octet-stream',
      disposition: 'attachment',
      etag: 'html',
    });
    const asset = await service.completeUpload(actor, grant.assetId);
    expect(asset.mimeType).toBe('text/html');
    expect(active.get(asset.id)!.storageKey).toMatch(/original\.html$/);
    expect((await service.download(actor, asset.id)).bytes).toEqual(html);
    expect((await service.access(actor, [asset.id])).assets[0]!.url).toBe(`/api/v1/assets/${asset.id}/content`);
    await expect(service.access({ ...actor, workspaceId: randomUUID() as never }, [asset.id])).rejects.toBeInstanceOf(
      AssetNotFoundError,
    );
  });

  it.each([
    { mimeType: 'text/html', disposition: 'attachment' },
    { mimeType: 'application/octet-stream', disposition: undefined },
    { mimeType: 'application/octet-stream', disposition: 'inline' },
  ])('rejects unsafe HTML direct-upload object metadata $mimeType/$disposition', async metadata => {
    const { service, storage, pending, files, active } = setup();
    const html = new TextEncoder().encode('<p>html</p>');
    const grant = await service.initiateUpload(actor, {
      filename: 'report.html',
      mimeType: 'text/html',
      size: html.length,
    });
    files.set(pending.get(grant.assetId)!.storageKey, html);
    storage.direct.inspect = async () => ({ size: html.length, ...metadata, etag: 'html' });
    await expect(service.completeUpload(actor, grant.assetId)).rejects.toBeInstanceOf(InvalidAssetContentError);
    expect(active.size).toBe(0);
  });

  it('rejects HTML metadata above 5 MiB before issuing grants', async () => {
    const { service, pending } = setup();
    await expect(
      service.initiateUpload(actor, { filename: 'report.html', mimeType: 'text/html', size: 5 * 1024 * 1024 + 1 }),
    ).rejects.toBeInstanceOf(AssetTooLargeError);
    expect(pending.size).toBe(0);
  });
  it('keeps the workspace/date/asset key fixed from grant through activation and read access', async () => {
    const { service, storage, initiate, pending, files, active, advance } = setup(new Date('2026-09-06T23:59:00Z'));
    const signedKeys: string[] = [];
    storage.direct.signUpload = async (key?: string) => {
      signedKeys.push(key!);
      return { url: 'https://s3.example.test/upload', headers: { 'Content-Type': 'text/plain', 'If-None-Match': '*' } };
    };
    storage.direct.signRead = async (key?: string) => {
      signedKeys.push(key!);
      return 'https://s3.example.test/read';
    };
    const grant = await initiate();
    const key = `workspaces/${actor.workspaceId}/assets/2026/09/06/${grant.assetId}/original.txt`;
    expect(pending.get(grant.assetId)!.storageKey).toBe(key);
    files.set(key, bytes);
    advance(120_000);
    await service.completeUpload(actor, grant.assetId);
    await service.access(actor, [grant.assetId]);
    expect(active.get(grant.assetId)!.storageKey).toBe(key);
    expect(signedKeys).toEqual([key, key]);
    const second = await initiate();
    expect(pending.get(second.assetId)!.storageKey).not.toBe(key);
  });
  it('validates metadata before registering an upload', async () => {
    const { service, pending } = setup();
    await expect(
      service.initiateUpload(actor, { filename: 'bad.html', mimeType: 'text/plain', size: 5 }),
    ).rejects.toBeInstanceOf(UnsupportedAssetTypeError);
    await expect(
      service.initiateUpload(actor, { filename: 'ok.txt', mimeType: 'text/plain', size: MAX_ASSET_SIZE_BYTES + 1 }),
    ).rejects.toBeInstanceOf(AssetTooLargeError);
    await expect(
      service.initiateUpload(actor, { filename: 'ok.txt', mimeType: 'text/plain', size: 0 }),
    ).rejects.toBeInstanceOf(InvalidAssetContentError);
    expect(pending.size).toBe(0);
  });
  it('rejects missing, foreign and unuploaded intents without activation', async () => {
    const { service, initiate, active } = setup();
    await expect(service.completeUpload(actor, randomUUID())).rejects.toBeInstanceOf(AssetNotFoundError);
    const grant = await initiate();
    await expect(
      service.completeUpload({ ...actor, workspaceId: randomUUID() as never }, grant.assetId),
    ).rejects.toBeInstanceOf(AssetNotFoundError);
    await expect(service.completeUpload(actor, grant.assetId)).rejects.toBeInstanceOf(InvalidAssetContentError);
    expect(active.size).toBe(0);
  });
  it('checks actual size and content then activates once with a canonical server hash', async () => {
    const { service, initiate, pending, files, active } = setup();
    const grant = await initiate();
    const intent = pending.get(grant.assetId)!;
    files.set(intent.storageKey, new TextEncoder().encode('wrong-size'));
    await expect(service.completeUpload(actor, grant.assetId)).rejects.toBeInstanceOf(InvalidAssetContentError);
    files.set(intent.storageKey, Uint8Array.of(0xff, 0xff, 0xff, 0xff, 0xff));
    await expect(service.completeUpload(actor, grant.assetId)).rejects.toBeInstanceOf(InvalidAssetContentError);
    files.set(intent.storageKey, bytes);
    const result = await service.completeUpload(actor, grant.assetId);
    expect(result.sha256).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
    await expect(service.completeUpload(actor, grant.assetId)).resolves.toEqual(result);
    expect(active.size).toBe(1);
  });
  it('rejects actual bytes that differ from matching HEAD metadata', async () => {
    const { service, storage, initiate, pending, files, active } = setup(new Date('2026-09-06T23:59:00Z'));
    const grant = await initiate();
    files.set(pending.get(grant.assetId)!.storageKey, new TextEncoder().encode('more bytes'));
    storage.direct.inspect = async () => ({ size: 5, mimeType: 'text/plain', etag: 'etag' });
    await expect(service.completeUpload(actor, grant.assetId)).rejects.toBeInstanceOf(InvalidAssetContentError);
    expect(active.size).toBe(0);
  });

  it('does not clean completed uploads after expiry; expired pending uploads cannot activate', async () => {
    const { service, initiate, pending, files, advance } = setup();
    const grant = await initiate();
    files.set(pending.get(grant.assetId)!.storageKey, bytes);
    const result = await service.completeUpload(actor, grant.assetId);
    const expired = await initiate();
    files.set(pending.get(expired.assetId)!.storageKey, bytes);
    advance();
    await expect(service.completeUpload(actor, expired.assetId)).rejects.toBeInstanceOf(InvalidAssetContentError);
    expect((await service.cleanupExpiredUploads()).count).toBe(1);
    await expect(service.completeUpload(actor, grant.assetId)).resolves.toEqual(result);
    expect(files.size).toBe(1);
  });
  it('deduplicates access and fails the whole batch on foreign or pending assets', async () => {
    const { service, initiate, pending, files } = setup();
    const grant = await initiate();
    await expect(service.access(actor, [grant.assetId])).rejects.toBeInstanceOf(AssetNotFoundError);
    files.set(pending.get(grant.assetId)!.storageKey, bytes);
    await service.completeUpload(actor, grant.assetId);
    expect((await service.access(actor, [grant.assetId, grant.assetId])).assets).toHaveLength(1);
    await expect(service.access(actor, [grant.assetId, randomUUID()])).rejects.toBeInstanceOf(AssetNotFoundError);
    await expect(
      service.access(
        actor,
        Array.from({ length: 101 }, () => randomUUID()),
      ),
    ).rejects.toBeInstanceOf(InvalidAssetContentError);
  });
});
