import { extractAssetReferences, parseEditorDocument } from '@dontskb/editor';
import { and, eq, inArray } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { agentAssetReferences, assets } from '../../../db/schema';
import { AssetNotFoundError } from '../../assets/domain/asset';
import type { AgentState } from '../domain/agent-state';
type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];
/** Caller holds the workspace advisory lock, shared with orphan cleanup and content writes. */
export async function syncAgentAssetReferences(
  tx: Transaction,
  workspaceId: string,
  conversationId: string,
  state: AgentState,
) {
  const ids = new Set<string>();
  const content = (value: unknown) => {
    if (value !== undefined) for (const ref of extractAssetReferences(parseEditorDocument(value))) ids.add(ref.assetId);
  };
  for (const message of state.messages)
    for (const context of message.contexts) {
      if (context.assetId) ids.add(context.assetId);
      content(context.content);
    }
  for (const proposal of state.proposals)
    if (['pending', 'executing'].includes(proposal.status)) {
      const preview = proposal.preview as { document?: { content?: unknown }; before?: { content?: unknown } };
      content(preview.document?.content);
      content(preview.before?.content);
    }
  const rows = ids.size
    ? await tx
        .select({ id: assets.id })
        .from(assets)
        .where(and(eq(assets.workspaceId, workspaceId), eq(assets.status, 'active'), inArray(assets.id, [...ids])))
    : [];
  for (const id of ids) if (!rows.some(row => row.id === id)) throw new AssetNotFoundError(id);
  const retained = await tx
    .select({ assetId: agentAssetReferences.assetId })
    .from(agentAssetReferences)
    .where(eq(agentAssetReferences.conversationId, conversationId));
  const removed = retained.filter(row => !ids.has(row.assetId)).map(row => row.assetId);
  const added = [...ids].filter(id => !retained.some(row => row.assetId === id));
  if (removed.length)
    await tx
      .delete(agentAssetReferences)
      .where(
        and(eq(agentAssetReferences.conversationId, conversationId), inArray(agentAssetReferences.assetId, removed)),
      );
  if (added.length)
    await tx.insert(agentAssetReferences).values(added.map(assetId => ({ conversationId, workspaceId, assetId })));
}
