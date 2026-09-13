import { extractAssetReferences, parseVersionedDocument } from '@dontskb/editor';
import { and, asc, eq, lte, notInArray, or, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import {
  agentAssetReferences,
  assets,
  assetUploads,
  captureAssetReferences,
  documentAssetReferences,
  documentChanges,
  documents,
  documentVersions,
} from '../../../db/schema';
import type { AssetCleanupRepository, AssetCleanupResult } from '../application/cleanup-assets';

type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];

async function references(tx: Transaction, workspaceId: string): Promise<Set<string>> {
  const refs = new Set<string>();
  const snapshots: { content: unknown; contentSchemaVersion: number }[] = [
    ...(await tx
      .select({ content: documents.content, contentSchemaVersion: documents.contentSchemaVersion })
      .from(documents)
      .where(eq(documents.workspaceId, workspaceId))),
    ...(await tx
      .select({ content: documentVersions.content, contentSchemaVersion: documentVersions.contentSchemaVersion })
      .from(documentVersions)
      .where(eq(documentVersions.workspaceId, workspaceId))),
  ];
  for (const row of await tx
    .select({ response: documentChanges.response })
    .from(documentChanges)
    .where(eq(documentChanges.workspaceId, workspaceId))) {
    const response = row.response as { document?: { content?: unknown; contentSchemaVersion?: unknown } } | null;
    if (!response?.document || typeof response.document.contentSchemaVersion !== 'number')
      throw new Error('Unrecognized receipt snapshot.');
    snapshots.push({
      content: response.document.content,
      contentSchemaVersion: response.document.contentSchemaVersion,
    });
  }
  for (const snapshot of snapshots) {
    for (const ref of extractAssetReferences(parseVersionedDocument(snapshot.content, snapshot.contentSchemaVersion)))
      refs.add(ref.assetId);
  }
  // Retain any persisted projection too, including inconsistent legacy projections.
  for (const row of await tx
    .select({ assetId: documentAssetReferences.assetId })
    .from(documentAssetReferences)
    .where(eq(documentAssetReferences.workspaceId, workspaceId)))
    refs.add(row.assetId);
  for (const row of await tx
    .select({ assetId: agentAssetReferences.assetId })
    .from(agentAssetReferences)
    .where(eq(agentAssetReferences.workspaceId, workspaceId)))
    refs.add(row.assetId);
  // Captures retain their references even in Trash, for both user content and
  // preview roles. Creation takes this same workspace lock before validating assets.
  for (const row of await tx
    .select({ assetId: captureAssetReferences.assetId })
    .from(captureAssetReferences)
    .where(eq(captureAssetReferences.workspaceId, workspaceId)))
    refs.add(row.assetId);
  return refs;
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
          // Parse every retained snapshot once under this lock, including deleting retries.
          const retained = [...(await references(tx, workspace.workspaceId))];
          const selected = await tx
            .select()
            .from(assets)
            .where(
              and(
                eq(assets.workspaceId, workspace.workspaceId),
                eligible,
                retained.length ? notInArray(assets.id, retained) : undefined,
              ),
            )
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
