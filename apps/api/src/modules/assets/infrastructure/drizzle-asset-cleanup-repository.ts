import { and, asc, eq, lte, notExists, or, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import {
  agentAssetReferences,
  assets,
  assetUploads,
  blogAssetReferences,
  captureAssetReferences,
  documentAssetReferences,
  documentChangeAssetReferences,
  documentChanges,
  documents,
  documentVersionAssetReferences,
  documentVersions,
} from '../../../db/schema';
import type { AssetCleanupRepository, AssetCleanupResult } from '../application/cleanup-assets';

type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];

async function requireCompleteProjections(tx: Transaction, workspaceId: string): Promise<void> {
  // Partial workspace indexes make this constant-memory check independent of body/history size.
  for (const table of [documents, documentVersions, documentChanges]) {
    const pending = await tx
      .select({ workspaceId: table.workspaceId })
      .from(table)
      .where(and(eq(table.workspaceId, workspaceId), eq(table.assetReferencesProjected, false)))
      .limit(1);
    if (pending.length) throw new Error('Asset references have not been projected for this workspace.');
  }
}

export class DrizzleAssetCleanupRepository implements AssetCleanupRepository {
  constructor(private readonly db: DatabaseClient) {}

  async run(
    cutoff: Date,
    limit: number,
    execute: boolean,
    remove: (key: string) => Promise<void>,
  ): Promise<AssetCleanupResult> {
    const result = { candidates: 0, deleted: 0, failed: 0, blocked: 0 };
    const eligible = or(eq(assets.status, 'deleting'), and(eq(assets.status, 'active'), lte(assets.createdAt, cutoff)));
    // Enumerate workspaces rather than assets: protected old rows cannot starve later orphans.
    const workspaces = await this.db.selectDistinct({ workspaceId: assets.workspaceId }).from(assets).where(eligible);
    for (const workspace of workspaces) {
      if (result.candidates >= limit) break;
      let candidates: (typeof assets.$inferSelect)[];
      try {
        candidates = await this.db.transaction(async tx => {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${workspace.workspaceId}, 0))`);
          await requireCompleteProjections(tx, workspace.workspaceId);
          const unreferenced = [
            documentAssetReferences,
            documentVersionAssetReferences,
            documentChangeAssetReferences,
            captureAssetReferences,
            agentAssetReferences,
            blogAssetReferences,
          ].map(table =>
            notExists(
              tx
                .select({ assetId: table.assetId })
                .from(table)
                .where(and(eq(table.workspaceId, assets.workspaceId), eq(table.assetId, assets.id))),
            ),
          );
          const selected = await tx
            .select()
            .from(assets)
            .where(and(eq(assets.workspaceId, workspace.workspaceId), eligible, ...unreferenced))
            .orderBy(asc(assets.createdAt), asc(assets.id))
            .limit(limit - result.candidates)
            .for('update');
          if (execute)
            for (const candidate of selected) {
              await tx.update(assets).set({ status: 'deleting' }).where(eq(assets.id, candidate.id));
            }
          return selected;
        });
      } catch {
        result.blocked++;
        continue;
      }
      result.candidates += candidates.length;
      if (!execute) continue;
      for (const candidate of candidates) {
        try {
          // The deleting markers must be committed before any external storage operation.
          await remove(candidate.storageKey);
          await this.db.transaction(async tx => {
            await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${candidate.workspaceId}, 0))`);
            await tx
              .delete(assetUploads)
              .where(
                and(
                  eq(assetUploads.workspaceId, candidate.workspaceId),
                  eq(assetUploads.storageKey, candidate.storageKey),
                  eq(assetUploads.status, 'completed'),
                ),
              );
            await tx.delete(assets).where(and(eq(assets.id, candidate.id), eq(assets.status, 'deleting')));
          });
          result.deleted++;
        } catch {
          result.failed++;
        }
      }
    }
    return result;
  }
}
