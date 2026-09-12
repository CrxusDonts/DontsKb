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
  constructor(name: string) {
    super(name);
    this.version(1).stores({ drafts: 'id, updatedAt' });
  }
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
  save(draft: CaptureDraft): Promise<CaptureDraft> {
    return this.database.transaction('rw', this.database.drafts, async () => {
      const current = await this.database.drafts.get(draft.id);
      supported(current);
      supported(draft);
      const saved = { ...draft, updatedAt: Math.max(Date.now(), (current?.updatedAt ?? 0) + 1, draft.updatedAt) };
      await this.database.drafts.put(saved);
      return saved;
    });
  }
  clearIfUnchanged(id: string, updatedAt: number): Promise<boolean> {
    return this.database.transaction('rw', this.database.drafts, async () => {
      const current = await this.database.drafts.get(id);
      supported(current);
      if (!current || current.updatedAt !== updatedAt) return false;
      await this.database.drafts.delete(id);
      return true;
    });
  }
}
