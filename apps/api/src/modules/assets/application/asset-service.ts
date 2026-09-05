import { createHash, randomUUID } from 'node:crypto';

import type { ActorContext } from '@dontskb/shared';

import { AssetNotFoundError, toAssetMetadata, validateAssetUpload, type Asset, type AssetMetadata } from '../domain/asset';
import type { AssetRepository } from '../domain/asset-repository';
import type { AssetStorage } from '../domain/asset-storage';

type AssetServiceOptions = {
  createId?: () => string;
  now?: () => Date;
};

export class AssetService {
  private readonly createId: () => string;
  private readonly now: () => Date;

  constructor(
    private readonly assets: AssetRepository,
    private readonly storage: AssetStorage,
    options: AssetServiceOptions = {},
  ) {
    this.createId = options.createId ?? randomUUID;
    this.now = options.now ?? (() => new Date());
  }

  async upload(actor: ActorContext, input: {
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
  }): Promise<AssetMetadata> {
    const validated = validateAssetUpload(input);
    const id = this.createId();
    const storageKey = this.createId();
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
      createdAt: this.now(),
    } satisfies Asset;

    await this.storage.put(storageKey, input.bytes);
    await this.assets.save(asset);
    return toAssetMetadata(asset);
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
