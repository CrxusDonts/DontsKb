import Dexie, { type Table } from 'dexie';
import { platformStorageName } from '../../platform/storage-scope';
import type { AssetMetadata } from '../assets/asset-api';

export interface HtmlDraft {
  key: string;
  version: number;
  revision: string;
  sourceRevision: string;
  source: string;
  bytes: Uint8Array;
  filename: string;
  title: string;
  titleEdited?: boolean;
  parentId?: string | null;
  caption: string;
  height: number;
  externalResources: boolean;
  updatedAt: number;
  prepared?: { sourceRevision: string; asset: AssetMetadata };
  pendingUpload?: { sourceRevision: string; assetId: string };
  creationId?: string;
  creationPending?: boolean;
}
export interface HtmlDraftRepository {
  get(key: string): Promise<HtmlDraft | undefined>;
  put(draft: HtmlDraft, expectedRevision?: string | null): Promise<void>;
  delete(key: string, revision: string): Promise<boolean>;
}
class HtmlDraftDatabase extends Dexie {
  drafts!: Table<HtmlDraft, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ drafts: 'key' });
  }
}
function supported(draft: HtmlDraft) {
  if (draft.version !== 1) throw new Error('HTML 草稿使用了较新版本，请升级后重试；原内容已保留。');
}
export class HtmlDraftStore implements HtmlDraftRepository {
  private readonly database: HtmlDraftDatabase;
  constructor(name = platformStorageName('dontskb-html-drafts')) {
    this.database = new HtmlDraftDatabase(name);
  }
  async get(key: string): Promise<HtmlDraft | undefined> {
    const draft = await this.database.drafts.get(key);
    if (draft) supported(draft);
    return draft;
  }
  put(draft: HtmlDraft, expectedRevision?: string | null): Promise<void> {
    supported(draft);
    return this.database.transaction('rw', this.database.drafts, async () => {
      const stored = await this.database.drafts.get(draft.key);
      if (stored) supported(stored);
      if (expectedRevision !== undefined && (stored?.revision ?? null) !== expectedRevision)
        throw new Error('HTML 草稿已在另一窗口更新；当前内容未覆盖，请复制后重新打开。');
      await this.database.drafts.put(draft);
    });
  }
  delete(key: string, revision: string): Promise<boolean> {
    return this.database.transaction('rw', this.database.drafts, async () => {
      const current = await this.database.drafts.get(key);
      if (!current || current.revision !== revision) return false;
      supported(current);
      await this.database.drafts.delete(key);
      return true;
    });
  }
}
export const htmlDraftStore = new HtmlDraftStore();
