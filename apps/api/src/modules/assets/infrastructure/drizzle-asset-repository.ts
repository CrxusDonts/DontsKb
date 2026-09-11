import type { UserId, WorkspaceId } from '@dontskb/shared';
import { and, eq } from 'drizzle-orm';

import type { DatabaseClient } from '../../../db/client';
import { assets } from '../../../db/schema';
import type { Asset, AllowedAssetMimeType } from '../domain/asset';
import type { AssetRepository } from '../domain/asset-repository';

export class DrizzleAssetRepository implements AssetRepository {
  constructor(private readonly db: DatabaseClient) {}

  async save(asset: Asset): Promise<void> {
    await this.db.insert(assets).values(asset);
  }

  async findById(workspaceId: WorkspaceId, id: string): Promise<Asset | null> {
    const [row] = await this.db
      .select()
      .from(assets)
      .where(and(eq(assets.workspaceId, workspaceId), eq(assets.id, id), eq(assets.status, 'active')))
      .limit(1);
    if (row === undefined) return null;
    return {
      ...row,
      workspaceId: row.workspaceId as WorkspaceId,
      uploadedBy: row.uploadedBy as UserId,
      mimeType: row.mimeType as AllowedAssetMimeType,
      status: 'active',
    };
  }
}
