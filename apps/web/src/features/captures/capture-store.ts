import Dexie, { type Table } from 'dexie';
import type { CaptureCreateInput } from './capture-api';

export interface CaptureOwner {
  userId: string;
  workspaceId?: string;
}

export interface CaptureUploadDraft {
  id: string;
  file: File;
  status: 'uploading' | 'failed';
}
export interface CaptureDraft {
  owner: CaptureOwner;
  schemaVersion: 1;
  id: string;
  clientOperationId: string;
  rawText: string;
  userTitle: string;
  note: string;
  assetIds: string[];
  uploads: CaptureUploadDraft[];
  /** Keep confirmed upload bytes until the card receipt, so expired assets can be reuploaded. */
  completedUploads?: { id: string; assetId: string; file: File }[];
  assetRecoveryRequired?: boolean;
  /** Expired attachment identities without local File bytes; only explicit removal/replacement resolves them. */
  unresolvedAssetIds?: string[];
  updatedAt: number;
  /** Fingerprint of the last durable snapshot; follows stale tabs without a receipt ledger. */
  savedFingerprint?: string;
  /** Persist the exact attempted body before the request; retries must not change it. */
  submission?: CaptureCreateInput;
}
export function newCaptureDraft(owner: CaptureOwner): CaptureDraft {
  return {
    owner: { ...owner },
    schemaVersion: 1,
    id: crypto.randomUUID(),
    clientOperationId: crypto.randomUUID(),
    rawText: '',
    userTitle: '',
    note: '',
    assetIds: [],
    uploads: [],
    completedUploads: [],
    unresolvedAssetIds: [],
    updatedAt: Date.now(),
  };
}
type StoredDraft = Omit<CaptureDraft, 'schemaVersion' | 'owner'> & { schemaVersion: number; owner?: CaptureOwner };
function supported(draft: StoredDraft | undefined): asserts draft is CaptureDraft | undefined {
  if (draft && draft.schemaVersion !== 1)
    throw new Error(`草稿版本 ${draft.schemaVersion} 暂不支持，原始草稿已保留。请更新应用后重试。`);
}
class CaptureDatabase extends Dexie {
  drafts!: Table<StoredDraft, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ drafts: 'id, updatedAt' });
    this.version(2).stores({ drafts: 'id, updatedAt', receipts: 'id' });
    this.version(3).stores({ drafts: 'id, updatedAt', receipts: null });
    this.version(4).stores({ drafts: 'id, updatedAt, [owner.userId+owner.workspaceId+updatedAt]' });
    this.version(5).stores({
      drafts: 'id, updatedAt, [owner.userId+updatedAt], [owner.userId+owner.workspaceId+updatedAt]',
    });
  }
}
function comparable(draft: CaptureDraft): string {
  return JSON.stringify({
    clientOperationId: draft.clientOperationId,
    rawText: draft.rawText,
    userTitle: draft.userTitle,
    note: draft.note,
    assetIds: draft.assetIds,
    uploads: draft.uploads.map(upload => ({ id: upload.id, status: upload.status })),
    completedUploads: (draft.completedUploads ?? []).map(upload => ({ id: upload.id, assetId: upload.assetId })),
    assetRecoveryRequired: draft.assetRecoveryRequired ?? false,
    unresolvedAssetIds: draft.unresolvedAssetIds ?? [],
    submission: draft.submission ?? null,
  });
}
async function fingerprint(draft: CaptureDraft): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(comparable(draft)));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}
function forkDraft(draft: CaptureDraft): CaptureDraft {
  const clientOperationId = crypto.randomUUID();
  return {
    ...draft,
    id: crypto.randomUUID(),
    clientOperationId,
    ...(draft.submission
      ? {
          submission: {
            clientOperationId,
            rawText: draft.rawText,
            userTitle: draft.userTitle,
            note: draft.note,
            assetIds: draft.assetIds,
            source: draft.submission.source,
          },
        }
      : {}),
  };
}
class StaleCaptureSession extends Error {}
function requireCurrent(isCurrent: () => boolean) {
  if (!isCurrent()) throw new StaleCaptureSession();
}
export class CaptureStore {
  private readonly database: CaptureDatabase;
  readonly owner: Readonly<CaptureOwner>;
  constructor(name: string, owner: CaptureOwner) {
    if (!owner?.userId || owner.workspaceId === '') throw new Error('草稿缺少账号归属。');
    this.owner = Object.freeze({ ...owner });
    this.database = new CaptureDatabase(name);
  }
  private owns(draft: StoredDraft | undefined): boolean {
    return draft?.owner?.userId === this.owner.userId && draft?.owner?.workspaceId === this.owner.workspaceId;
  }
  private requireOwner(draft: StoredDraft) {
    if (!this.owns(draft)) throw new Error('草稿账号归属不匹配，原始草稿已保留。');
  }
  close() {
    this.database.close();
  }
  // Fingerprints are a derived checkpoint, not durable content authority. Rebase
  // the hint on the exact snapshot read so older projection algorithms cannot
  // turn an unchanged stale tab into a new operation after another tab deletes it.
  async get(id: string): Promise<CaptureDraft | undefined> {
    const draft = await this.database.drafts.get(id);
    if (!this.owns(draft)) return undefined;
    supported(draft);
    return draft ? { ...draft, savedFingerprint: await fingerprint(draft) } : undefined;
  }
  async latest(): Promise<CaptureDraft | undefined> {
    const collection =
      this.owner.workspaceId === undefined
        ? this.database.drafts
            .where('[owner.userId+updatedAt]')
            .between([this.owner.userId, Dexie.minKey], [this.owner.userId, Dexie.maxKey])
            .filter(draft => this.owns(draft))
        : this.database.drafts
            .where('[owner.userId+owner.workspaceId+updatedAt]')
            .between(
              [this.owner.userId, this.owner.workspaceId, Dexie.minKey],
              [this.owner.userId, this.owner.workspaceId, Dexie.maxKey],
            );
    const draft = await collection.last();
    supported(draft);
    return draft ? { ...draft, savedFingerprint: await fingerprint(draft) } : undefined;
  }
  async save(draft: CaptureDraft): Promise<CaptureDraft> {
    this.requireOwner(draft);
    supported(draft);
    const forked = forkDraft(draft);
    const [digest, forkDigest] = await Promise.all([fingerprint(draft), fingerprint(forked)]);
    return this.database.transaction('rw', this.database.drafts, async () => {
      const current = await this.database.drafts.get(draft.id);
      if (current) this.requireOwner(current);
      supported(current);
      if (current && comparable(current) === comparable(draft)) return { ...current, savedFingerprint: digest };
      // Missing persisted rows were acknowledged elsewhere. An unchanged checkpoint is a no-op;
      // every changed stale snapshot receives new identities, without retaining deleted IDs.
      if (!current && draft.savedFingerprint === digest) return draft;
      const conflict = Boolean(
        (!current && draft.savedFingerprint) ||
          (current && (current.updatedAt !== draft.updatedAt || current.submission)),
      );
      const candidate = conflict ? forked : draft;
      const saved = {
        ...candidate,
        savedFingerprint: conflict ? forkDigest : digest,
        updatedAt: Math.max(Date.now(), (current?.updatedAt ?? 0) + 1, draft.updatedAt + 1),
      };
      await this.database.drafts.put(saved);
      return saved;
    });
  }
  /** An authoritative rejection retires only the exact frozen request; concurrent content is preserved. */
  async releaseRejected(
    submitted: CaptureDraft,
    isCurrent: () => boolean = () => true,
    invalidateAssets = false,
  ): Promise<CaptureDraft | undefined> {
    this.requireOwner(submitted);
    supported(submitted);
    const { submission: _submission, ...content } = submitted;
    const editable: CaptureDraft = {
      ...content,
      clientOperationId: crypto.randomUUID(),
      ...(invalidateAssets
        ? {
            assetIds: [],
            completedUploads: [],
            assetRecoveryRequired: true,
            unresolvedAssetIds: [
              ...new Set([
                ...(content.unresolvedAssetIds ?? []),
                ...content.assetIds.filter(
                  assetId => !(content.completedUploads ?? []).some(upload => upload.assetId === assetId),
                ),
              ]),
            ],
            uploads: [
              ...content.uploads,
              ...(content.completedUploads ?? []).map(upload => ({
                id: upload.id,
                file: upload.file,
                status: 'failed' as const,
              })),
            ],
          }
        : {}),
    };
    const forked = { ...editable, id: crypto.randomUUID() };
    const [digest, forkDigest] = await Promise.all([fingerprint(editable), fingerprint(forked)]);
    try {
      return await this.database.transaction('rw', this.database.drafts, async () => {
        const current = await this.database.drafts.get(submitted.id);
        if (current) this.requireOwner(current);
        supported(current);
        requireCurrent(isCurrent);
        const matches = current?.updatedAt === submitted.updatedAt && comparable(current) === comparable(submitted);
        const saved = {
          ...(matches ? editable : forked),
          savedFingerprint: matches ? digest : forkDigest,
          updatedAt: Math.max(Date.now(), (current?.updatedAt ?? 0) + 1, submitted.updatedAt + 1),
        };
        await this.database.drafts.put(saved);
        requireCurrent(isCurrent);
        return saved;
      });
    } catch (error) {
      if (error instanceof StaleCaptureSession) return undefined;
      throw error;
    }
  }
  async clearIfUnchanged(id: string, updatedAt: number, isCurrent: () => boolean = () => true): Promise<boolean> {
    try {
      return await this.database.transaction('rw', this.database.drafts, async () => {
        const current = await this.database.drafts.get(id);
        if (!this.owns(current)) return false;
        supported(current);
        if (!current || current.updatedAt !== updatedAt) return false;
        requireCurrent(isCurrent);
        await this.database.drafts.delete(id);
        // Throwing here rolls back deletion if the owning form closed while IndexedDB yielded.
        requireCurrent(isCurrent);
        return true;
      });
    } catch (error) {
      if (error instanceof StaleCaptureSession) return false;
      throw error;
    }
  }
}
