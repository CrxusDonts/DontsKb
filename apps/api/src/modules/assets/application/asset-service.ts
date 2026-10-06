import { createHash, randomUUID } from 'node:crypto';
import type { ActorContext, WorkspaceId } from '@dontskb/shared';

import {
  type Asset,
  type AssetMetadata,
  AssetNotFoundError,
  assetObjectMimeType,
  InvalidAssetContentError,
  toAssetMetadata,
  validateAssetUpload,
  validateAssetUploadMetadata,
} from '../domain/asset';
import type { AssetRepository } from '../domain/asset-repository';
import type { AssetStorage } from '../domain/asset-storage';
import { createAssetStorageKey } from '../domain/asset-storage-key';
import { AssetStorageError, type AssetUploadRepository, DirectUploadUnavailableError } from '../domain/asset-upload';
import { UPLOAD_CLEANUP_GRACE_MS } from './cleanup-uploads';

type AssetServiceOptions = {
  createId?: () => string;
  now?: () => Date;
  uploads?: AssetUploadRepository;
  uploadTtlSeconds?: number;
  readTtlSeconds?: number;
};

export class AssetService {
  private readonly createId: () => string;
  private readonly now: () => Date;

  constructor(
    private readonly assets: AssetRepository,
    private readonly storage: AssetStorage,
    private readonly options: AssetServiceOptions = {},
  ) {
    this.createId = options.createId ?? randomUUID;
    this.now = options.now ?? (() => new Date());
  }

  async upload(
    actor: ActorContext,
    input: {
      filename: string;
      mimeType: string;
      bytes: Uint8Array;
    },
  ): Promise<AssetMetadata> {
    const validated = validateAssetUpload(input);
    const id = this.createId();
    const now = this.now();
    const storageKey = createAssetStorageKey({
      workspaceId: actor.workspaceId,
      assetId: id,
      createdAt: now,
      mimeType: validated.mimeType,
    });
    const asset = {
      id,
      workspaceId: actor.workspaceId,
      uploadedBy: actor.userId,
      filename: validated.filename,
      mimeType: validated.mimeType,
      size: input.bytes.byteLength,
      sha256: createHash('sha256').update(input.bytes).digest('hex'),
      storageKey,
      status: 'active',
      createdAt: now,
    } satisfies Asset;

    await this.storage.put(storageKey, input.bytes, validated.mimeType);
    await this.assets.save(asset);
    return toAssetMetadata(asset);
  }

  config(): { directUpload: boolean; htmlExcludedOrigins: string[] } {
    return {
      directUpload: this.storage.direct !== undefined,
      htmlExcludedOrigins: [...(this.storage.htmlExcludedOrigins ?? [])],
    };
  }

  /** Only call after publishing has authorized a current-version resource manifest entry. */
  async streamPublicationAsset(workspaceId: string, assetId: string): Promise<AsyncIterable<Uint8Array>> {
    const asset = await this.assets.findById(workspaceId as WorkspaceId, assetId);
    if (!asset || asset.status !== 'active') throw new AssetNotFoundError(assetId);
    try {
      if (this.storage.stream) return await this.storage.stream(asset.storageKey);
      const bytes = await this.storage.read(asset.storageKey);
      if (bytes.byteLength !== asset.size || bytes.byteLength > 20 * 1024 * 1024) throw new AssetStorageError();
      return (async function* () {
        yield bytes;
      })();
    } catch {
      throw new AssetStorageError();
    }
  }

  async initiateUpload(actor: ActorContext, input: { filename: string; mimeType: string; size: number }) {
    const validated = validateAssetUploadMetadata(input);
    const direct = this.storage.direct;
    const uploads = this.options.uploads;
    if (!direct || !uploads) throw new DirectUploadUnavailableError();
    const now = this.now();
    const expiresAt = new Date(now.getTime() + (this.options.uploadTtlSeconds ?? 600) * 1000);
    const id = this.createId();
    const upload = {
      id,
      workspaceId: actor.workspaceId,
      uploadedBy: actor.userId,
      ...validated,
      storageKey: createAssetStorageKey({
        workspaceId: actor.workspaceId,
        assetId: id,
        createdAt: now,
        mimeType: validated.mimeType,
      }),
      expectedSize: input.size,
      createdAt: now,
      expiresAt,
    };
    const signed = await direct.signUpload(upload.storageKey, upload.mimeType, expiresAt, now);
    await uploads.create(upload);
    return {
      assetId: upload.id,
      uploadUrl: signed.url,
      method: 'PUT' as const,
      headers: signed.headers,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async completeUpload(actor: ActorContext, id: string): Promise<AssetMetadata> {
    const direct = this.storage.direct;
    const uploads = this.options.uploads;
    if (!direct || !uploads) throw new DirectUploadUnavailableError();
    const asset = await uploads.complete(actor, id, async upload => {
      if (upload.expiresAt <= this.now()) throw new InvalidAssetContentError('Upload has expired.');
      const object = await direct.inspect(upload.storageKey);
      if (!object) throw new InvalidAssetContentError('Upload object is missing.');
      if (
        object.size !== upload.expectedSize ||
        object.mimeType !== assetObjectMimeType(upload.mimeType) ||
        (upload.mimeType === 'text/html' && object.disposition !== 'attachment')
      ) {
        throw new InvalidAssetContentError('Uploaded object metadata does not match the upload request.');
      }
      const bytes = await direct.read(upload.storageKey, object.etag);
      if (bytes.byteLength !== upload.expectedSize)
        throw new InvalidAssetContentError('Uploaded object size does not match the upload request.');
      const validated = validateAssetUpload({ ...upload, bytes });
      return {
        id: upload.id,
        workspaceId: upload.workspaceId,
        uploadedBy: upload.uploadedBy,
        ...validated,
        storageKey: upload.storageKey,
        size: bytes.byteLength,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        status: 'active',
        createdAt: this.now(),
      };
    });
    return toAssetMetadata(asset);
  }

  async access(actor: ActorContext, ids: string[]) {
    if (ids.length > 100) throw new InvalidAssetContentError('At most 100 asset IDs are allowed.');
    const assets = await Promise.all([...new Set(ids)].map(id => this.requireAsset(actor, id)));
    const now = this.now();
    const expiresAt = new Date(now.getTime() + (this.options.readTtlSeconds ?? 86400) * 1000);
    return {
      assets: await Promise.all(
        assets.map(async asset => ({
          id: asset.id,
          url:
            this.storage.direct && asset.mimeType !== 'text/html'
              ? await this.storage.direct.signRead(asset.storageKey, expiresAt, now)
              : `/api/v1/assets/${asset.id}/content`,
          expiresAt: expiresAt.toISOString(),
        })),
      ),
    };
  }

  async cleanupExpiredUploads(): Promise<number> {
    const direct = this.storage.direct;
    const uploads = this.options.uploads;
    if (!direct || !uploads) throw new DirectUploadUnavailableError();
    // Wait beyond signature expiry; never delete an object while its PUT grant is valid.
    const cutoff = new Date(this.now().getTime() - UPLOAD_CLEANUP_GRACE_MS);
    return uploads.cleanupExpired(cutoff, key => direct.remove(key));
  }

  async get(actor: ActorContext, id: string): Promise<AssetMetadata> {
    return toAssetMetadata(await this.requireAsset(actor, id));
  }

  async download(actor: ActorContext, id: string): Promise<{ asset: AssetMetadata; bytes: Uint8Array }> {
    const asset = await this.requireAsset(actor, id);
    return { asset: toAssetMetadata(asset), bytes: await this.storage.read(asset.storageKey) };
  }

  private async requireAsset(actor: ActorContext, id: string): Promise<Asset> {
    const asset = await this.assets.findById(actor.workspaceId, id);
    if (asset === null) throw new AssetNotFoundError(id);
    return asset;
  }
}
