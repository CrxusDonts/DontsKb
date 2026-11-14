import Dexie from 'dexie';
import type { CaptureDraft } from '../../../../src/features/captures/composing/capture-store';

// Frozen historical projections; deliberately do not call today's fingerprint.
export async function seedLegacyFrozenDraft(
  name: string,
  algorithm: 'initial' | 'asset-recovery' | 'unresolved-empty' = 'asset-recovery',
) {
  const draft: CaptureDraft = {
    owner: { userId: 'fixture-user', workspaceId: 'fixture-workspace' },
    schemaVersion: 1,
    id: crypto.randomUUID(),
    clientOperationId: crypto.randomUUID(),
    rawText: '历史冻结请求',
    userTitle: '',
    note: '',
    assetIds: [],
    uploads: [],
    updatedAt: 100,
  };
  draft.submission = { clientOperationId: draft.clientOperationId, rawText: draft.rawText, source: 'web' };
  const serialized = JSON.stringify({
    clientOperationId: draft.clientOperationId,
    rawText: draft.rawText,
    userTitle: draft.userTitle,
    note: draft.note,
    assetIds: draft.assetIds,
    uploads: [],
    ...(algorithm === 'initial' ? {} : { completedUploads: [], assetRecoveryRequired: false }),
    ...(algorithm === 'unresolved-empty' ? { unresolvedAssetIds: [] } : {}),
    submission: draft.submission,
  });
  draft.savedFingerprint = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized))),
    byte => byte.toString(16).padStart(2, '0'),
  ).join('');
  const db = new Dexie(name);
  db.version(3).stores({ drafts: 'id, updatedAt' });
  await db.table('drafts').put(draft);
  db.close();
  return draft;
}
