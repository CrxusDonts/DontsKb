import type { ActorContext, UserId, WorkspaceId } from '@dontskb/shared';
import { and, eq, lte } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { assets, assetUploads } from '../../../db/schema';
import { AssetNotFoundError, type Asset, type AllowedAssetMimeType } from '../domain/asset';
import { UPLOAD_CLEANUP_BATCH_SIZE } from '../application/cleanup-uploads';
import type { AssetUpload, AssetUploadRepository } from '../domain/asset-upload';

export class DrizzleAssetUploadRepository implements AssetUploadRepository {
  constructor(private readonly db: DatabaseClient) {}

  async create(upload: AssetUpload): Promise<void> {
    await this.db.insert(assetUploads).values(upload);
  }

  async complete(actor: ActorContext, id: string, activate: (upload: AssetUpload) => Promise<Asset>): Promise<Asset> {
    return this.db.transaction(async tx => {
      const [upload] = await tx
        .select()
        .from(assetUploads)
        .where(
          and(
            eq(assetUploads.id, id),
            eq(assetUploads.workspaceId, actor.workspaceId),
            eq(assetUploads.uploadedBy, actor.userId),
          ),
        )
        .for('update');
      if (!upload) throw new AssetNotFoundError(id);
      if (upload.status === 'completed') {
        const [active] = await tx
          .select()
          .from(assets)
          .where(and(eq(assets.id, id), eq(assets.workspaceId, actor.workspaceId), eq(assets.status, 'active')));
        if (!active) throw new AssetNotFoundError(id);
        return active as Asset;
      }
      const asset = await activate({
        ...upload,
        workspaceId: upload.workspaceId as WorkspaceId,
        uploadedBy: upload.uploadedBy as UserId,
        mimeType: upload.mimeType as AllowedAssetMimeType,
      });
      await tx.insert(assets).values(asset);
      await tx.update(assetUploads).set({ status: 'completed' }).where(eq(assetUploads.id, id));
      return asset;
    });
  }

  async previewExpired(cutoff: Date): Promise<number> {
    const expired = await this.db
      .select({ id: assetUploads.id })
      .from(assetUploads)
      .where(and(eq(assetUploads.status, 'pending'), lte(assetUploads.expiresAt, cutoff)))
      .orderBy(assetUploads.expiresAt)
      .limit(UPLOAD_CLEANUP_BATCH_SIZE);
    return expired.length;
  }

  async cleanupExpired(cutoff: Date, remove: (storageKey: string) => Promise<void>): Promise<number> {
    return this.db.transaction(async tx => {
      const expired = await tx
        .select()
        .from(assetUploads)
        .where(and(eq(assetUploads.status, 'pending'), lte(assetUploads.expiresAt, cutoff)))
        .orderBy(assetUploads.expiresAt)
        .limit(UPLOAD_CLEANUP_BATCH_SIZE)
        .for('update', { skipLocked: true });
      for (const upload of expired) {
        await remove(upload.storageKey);
        await tx.delete(assetUploads).where(eq(assetUploads.id, upload.id));
      }
      return expired.length;
    });
  }
}
