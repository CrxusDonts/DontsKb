import { and, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { assets } from '../../../db/schema';

type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];
/** Publication callers hold the workspace lock; never authorizes public reads by itself. */
export async function publicationAsset(transaction: Transaction, workspaceId: string, assetId: string) {
  const [asset] = await transaction
    .select({
      id: assets.id,
      filename: assets.filename,
      mimeType: assets.mimeType,
      size: assets.size,
      status: assets.status,
    })
    .from(assets)
    .where(and(eq(assets.workspaceId, workspaceId), eq(assets.id, assetId)))
    .limit(1);
  return asset ?? null;
}
