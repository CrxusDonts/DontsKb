import Dexie, { type Table } from 'dexie';
import type { CaptureCreateInput } from './capture-api';

export interface CaptureUploadDraft {
  id: string;
  file: File;
  status: 'uploading' | 'failed';
}
export interface CaptureDraft {
  schemaVersion: 1;
  id: string;
  clientOperationId: string;
  rawText: string;
  userTitle: string;
  note: string;
  assetIds: string[];
  uploads: CaptureUploadDraft[];
  updatedAt: number;
  /** Persist the exact attempted body before the request; retries must not change it. */
  submission?: CaptureCreateInput;
}
export function newCaptureDraft(): CaptureDraft {
  return {
    schemaVersion: 1,
    id: crypto.randomUUID(),
    clientOperationId: crypto.randomUUID(),
    rawText: '',
    userTitle: '',
    note: '',
    assetIds: [],
    uploads: [],
    updatedAt: Date.now(),
  };
}
type StoredDraft = Omit<CaptureDraft, 'schemaVersion'> & { schemaVersion: number };
function supported(draft: StoredDraft | undefined): asserts draft is CaptureDraft | undefined {
  if (draft && draft.schemaVersion !== 1)
    throw new Error(`草稿版本 ${draft.schemaVersion} 暂不支持，原始草稿已保留。请更新应用后重试。`);
}
class CaptureDatabase extends Dexie {
  drafts!: Table<StoredDraft, string>;
  receipts!: Table<{ id: string; fingerprint: string }, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ drafts: 'id, updatedAt' });
    this.version(2).stores({ drafts: 'id, updatedAt', receipts: 'id' });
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
export class CaptureStore {
  private readonly database: CaptureDatabase;
  constructor(name = 'dontskb-capture-drafts') {
    this.database = new CaptureDatabase(name);
  }
  close() {
    this.database.close();
  }
  async get(id: string): Promise<CaptureDraft | undefined> {
    const draft = await this.database.drafts.get(id);
    supported(draft);
    return draft;
  }
  async latest(): Promise<CaptureDraft | undefined> {
    const draft = await this.database.drafts.orderBy('updatedAt').last();
    supported(draft);
    return draft;
  }
  async save(draft: CaptureDraft): Promise<CaptureDraft> {
    supported(draft);
    const digest = await fingerprint(draft);
    return this.database.transaction('rw', this.database.drafts, this.database.receipts, async () => {
      const current = await this.database.drafts.get(draft.id);
      supported(current);
      if (current && comparable(current) === comparable(draft)) return current;
      const receipt = !current ? await this.database.receipts.get(draft.id) : undefined;
      // A late checkpoint of the exact acknowledged body must not resurrect it.
      if (receipt?.fingerprint === digest) return draft;
      const conflict = Boolean(receipt || (current && (current.updatedAt !== draft.updatedAt || current.submission)));
      const candidate = conflict ? forkDraft(draft) : draft;
      const saved = {
        ...candidate,
        updatedAt: Math.max(Date.now(), (current?.updatedAt ?? 0) + 1, draft.updatedAt + 1),
      };
      await this.database.drafts.put(saved);
      return saved;
    });
  }
  async clearIfUnchanged(id: string, updatedAt: number): Promise<boolean> {
    const snapshot = await this.get(id);
    if (!snapshot || snapshot.updatedAt !== updatedAt) return false;
    const digest = await fingerprint(snapshot);
    return this.database.transaction('rw', this.database.drafts, this.database.receipts, async () => {
      const current = await this.database.drafts.get(id);
      supported(current);
      if (!current || current.updatedAt !== updatedAt) return false;
      // Keep only a digest so stale tabs cannot reuse an acknowledged identity for changed input.
      await this.database.receipts.put({ id, fingerprint: digest });
      await this.database.drafts.delete(id);
      return true;
    });
  }
}
