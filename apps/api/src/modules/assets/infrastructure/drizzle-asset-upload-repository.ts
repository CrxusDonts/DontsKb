import { randomUUID } from 'node:crypto';
import type { ActorContext, UserId, WorkspaceId } from '@dontskb/shared';
import { and, eq, isNull, lte, or, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { assets, assetUploads } from '../../../db/schema';
import { AssetNotFoundError, InvalidAssetContentError, type Asset, type AllowedAssetMimeType } from '../domain/asset';
import { UPLOAD_CLEANUP_BATCH_SIZE } from '../application/cleanup-uploads';
import {
  AssetStorageError,
  UPLOAD_CLAIM_MS,
  type AssetUpload,
  type AssetUploadRepository,
  type CompletionClaim,
  type UploadClaim,
} from '../domain/asset-upload';

const owner = (actor: ActorContext, id: string) =>
  and(
    eq(assetUploads.id, id),
    eq(assetUploads.workspaceId, actor.workspaceId),
    eq(assetUploads.uploadedBy, actor.userId),
  );
const available = () =>
  or(isNull(assetUploads.claimExpiresAt), lte(assetUploads.claimExpiresAt, sql`clock_timestamp()`));
const eligible = (cutoff: Date) =>
  and(
    available(),
    or(
      and(
        or(eq(assetUploads.status, 'pending'), eq(assetUploads.status, 'completing')),
        lte(assetUploads.expiresAt, cutoff),
      ),
      and(
        eq(assetUploads.status, 'cleaning'),
        or(isNull(assetUploads.nextCleanupAt), lte(assetUploads.nextCleanupAt, sql`clock_timestamp()`)),
      ),
    ),
  );
const leaseExpiry = () => sql`clock_timestamp() + (${UPLOAD_CLAIM_MS} * interval '1 millisecond')`;
function intent(row: typeof assetUploads.$inferSelect): AssetUpload {
  return {
    ...row,
    workspaceId: row.workspaceId as WorkspaceId,
    uploadedBy: row.uploadedBy as UserId,
    mimeType: row.mimeType as AllowedAssetMimeType,
  };
}

export class DrizzleAssetUploadRepository implements AssetUploadRepository {
  constructor(private readonly db: DatabaseClient) {}
  async create(upload: AssetUpload): Promise<void> {
    await this.db
      .insert(assetUploads)
      .values({ ...upload, status: 'pending', claimToken: null, claimExpiresAt: null, nextCleanupAt: null });
  }

  async claimCompletion(actor: ActorContext, id: string): Promise<CompletionClaim> {
    return this.db.transaction(async tx => {
      const [row] = await tx.select().from(assetUploads).where(owner(actor, id)).for('update');
      if (!row || row.status === 'cleaning') throw new AssetNotFoundError(id);
      if (row.status === 'completed') {
        const [asset] = await tx
          .select()
          .from(assets)
          .where(and(eq(assets.id, id), eq(assets.workspaceId, actor.workspaceId), eq(assets.status, 'active')));
        if (!asset) throw new AssetNotFoundError(id);
        return { kind: 'completed', asset: asset as Asset };
      }
      const [timing] = await tx
        .select({
          expired: sql<boolean>`${assetUploads.expiresAt} <= clock_timestamp()`,
          busy: sql<boolean>`${assetUploads.claimExpiresAt} > clock_timestamp()`,
        })
        .from(assetUploads)
        .where(eq(assetUploads.id, id));
      if (timing!.expired) throw new InvalidAssetContentError('Upload has expired.');
      if (timing!.busy) return { kind: 'busy' };
      const token = randomUUID();
      await tx
        .update(assetUploads)
        .set({ status: 'completing', claimToken: token, claimExpiresAt: leaseExpiry() })
        .where(eq(assetUploads.id, id));
      return { kind: 'claimed', claim: { upload: intent(row), token } };
    });
  }

  async activate(actor: ActorContext, claim: UploadClaim, asset: Asset): Promise<Asset> {
    return this.db.transaction(async tx => {
      const [row] = await tx
        .update(assetUploads)
        .set({ status: 'completed', claimToken: null, claimExpiresAt: null })
        .where(
          and(
            owner(actor, claim.upload.id),
            eq(assetUploads.status, 'completing'),
            eq(assetUploads.claimToken, claim.token),
            sql`${assetUploads.claimExpiresAt} > clock_timestamp()`,
          ),
        )
        .returning();
      if (!row) throw new AssetStorageError();
      if (
        asset.id !== row.id ||
        asset.workspaceId !== row.workspaceId ||
        asset.uploadedBy !== row.uploadedBy ||
        asset.storageKey !== row.storageKey ||
        asset.filename !== row.filename ||
        asset.mimeType !== row.mimeType ||
        asset.size !== row.expectedSize ||
        asset.status !== 'active'
      )
        throw new AssetStorageError();
      await tx.insert(assets).values(asset);
      return asset;
    });
  }

  async releaseCompletion(actor: ActorContext, claim: UploadClaim): Promise<void> {
    await this.db
      .update(assetUploads)
      .set({ status: 'pending', claimToken: null, claimExpiresAt: null })
      .where(
        and(
          owner(actor, claim.upload.id),
          eq(assetUploads.status, 'completing'),
          eq(assetUploads.claimToken, claim.token),
        ),
      );
  }

  async previewExpired(cutoff: Date): Promise<number> {
    return (
      await this.db
        .select({ id: assetUploads.id })
        .from(assetUploads)
        .where(eligible(cutoff))
        .limit(UPLOAD_CLEANUP_BATCH_SIZE)
    ).length;
  }

  async claimCleanup(cutoff: Date): Promise<UploadClaim | null> {
    return this.db.transaction(async tx => {
      const [row] = await tx
        .select()
        .from(assetUploads)
        .where(eligible(cutoff))
        .orderBy(sql`coalesce(${assetUploads.nextCleanupAt}, ${assetUploads.expiresAt})`, assetUploads.id)
        .limit(1)
        .for('update', { skipLocked: true });
      if (!row) return null;
      const token = randomUUID();
      // Irreversible: an expired DELETE worker may still deliver its request later.
      await tx
        .update(assetUploads)
        .set({ status: 'cleaning', claimToken: token, claimExpiresAt: leaseExpiry() })
        .where(eq(assetUploads.id, row.id));
      return { upload: intent(row), token };
    });
  }

  async finishCleanup(claim: UploadClaim, succeeded: boolean): Promise<boolean> {
    const rows = await this.db
      .update(assetUploads)
      .set({
        claimToken: null,
        claimExpiresAt: null,
        // Keep the tombstone: a previously accepted PUT can still arrive after DELETE.
        nextCleanupAt: sql`clock_timestamp() + (${succeeded ? 86400 : 60} * interval '1 second')`,
      })
      .where(
        and(
          eq(assetUploads.id, claim.upload.id),
          eq(assetUploads.status, 'cleaning'),
          eq(assetUploads.claimToken, claim.token),
          sql`${assetUploads.claimExpiresAt} > clock_timestamp()`,
        ),
      )
      .returning({ id: assetUploads.id });
    return rows.length === 1;
  }
}
