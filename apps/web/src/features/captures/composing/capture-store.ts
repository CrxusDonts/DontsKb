import Dexie, { type Table } from 'dexie';
import type { CaptureCreateRequest } from '../capture-api';

export interface CaptureOwner {
  userId: string;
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
  title: string;
  entry: string;
  tags?: string[] | undefined;
  dismissedTags?: string[] | undefined;
  assetIds: string[];
  uploads: CaptureUploadDraft[];
  /** Keep confirmed upload bytes until the card receipt, so expired assets can be reuploaded. */
  completedUploads?: { id: string; assetId: string; file: File }[];
  assetRecoveryRequired?: boolean;
  updatedAt: number;
  /** 最近保存快照的指纹，用于识别其他标签页留下的旧草稿。 */
  savedFingerprint?: string;
  /** 请求前保存完整提交内容；重试时沿用这份内容。 */
  submission?: CaptureCreateRequest;
}
export function newCaptureDraft(owner: CaptureOwner): CaptureDraft {
  return {
    owner: { userId: owner.userId },
    schemaVersion: 1,
    id: crypto.randomUUID(),
    clientOperationId: crypto.randomUUID(),
    rawText: '',
    title: '',
    entry: '',
    assetIds: [],
    uploads: [],
    completedUploads: [],
    updatedAt: Date.now(),
  };
}
type StoredDraft = Omit<CaptureDraft, 'schemaVersion' | 'owner'> & { schemaVersion: number; owner?: CaptureOwner };
function supported(draft: StoredDraft | undefined): asserts draft is CaptureDraft | undefined {
  if (draft && draft.schemaVersion !== 1)
    throw new Error(`草稿版本 ${draft.schemaVersion} 暂不支持，原始草稿已保留。请更新应用后重试。`);
}
// Check the actual upgrade transaction, so a database created by another tab
// between inspection and open cannot run the historical destructive migration.
function safeIndexedDB(): IDBFactory {
  return new Proxy(indexedDB, {
    get(factory, property) {
      if (property === 'open')
        return (name: string, version?: number) => {
          const request = version === undefined ? factory.open(name) : factory.open(name, version);
          return new Proxy(request, {
            get(target, key) {
              const value = Reflect.get(target, key, target);
              return typeof value === 'function' ? value.bind(target) : value;
            },
            set(target, key, value) {
              if (key === 'onupgradeneeded' && typeof value === 'function') {
                return Reflect.set(
                  target,
                  key,
                  function (event: IDBVersionChangeEvent) {
                    if (event.oldVersion > 0 && event.oldVersion < 30) {
                      target.transaction?.abort();
                      return;
                    }
                    value.call(target, event);
                  },
                  target,
                );
              }
              return Reflect.set(target, key, value, target);
            },
          });
        };
      const value = Reflect.get(factory, property, factory);
      return typeof value === 'function' ? value.bind(factory) : value;
    },
  });
}
class CaptureDatabase extends Dexie {
  drafts!: Table<StoredDraft, string>;
  constructor(name: string) {
    super(name, { indexedDB: safeIndexedDB(), IDBKeyRange });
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
    title: draft.title,
    entry: draft.entry,
    ...(draft.tags?.length ? { tags: draft.tags } : {}),
    ...(draft.dismissedTags?.length ? { dismissedTags: draft.dismissedTags } : {}),
    assetIds: draft.assetIds,
    uploads: draft.uploads.map(upload => ({ id: upload.id, status: upload.status })),
    completedUploads: (draft.completedUploads ?? []).map(upload => ({ id: upload.id, assetId: upload.assetId })),
    assetRecoveryRequired: draft.assetRecoveryRequired ?? false,
    unresolvedAssetIds: [],
    submission: draft.submission ?? null,
  });
}
async function fingerprint(draft: CaptureDraft): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(comparable(draft)));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}
function forkDraft(draft: CaptureDraft): CaptureDraft {
  const clientOperationId = crypto.randomUUID();
  const title = draft.title.trim();
  const entry = draft.entry.trim();
  return {
    ...draft,
    id: crypto.randomUUID(),
    clientOperationId,
    ...(draft.submission
      ? {
          submission: {
            clientOperationId,
            rawText: draft.rawText,
            ...(title ? { title } : {}),
            ...(entry ? { entry } : {}),
            ...(draft.submission.sourceUrl ? { sourceUrl: draft.submission.sourceUrl } : {}),
            ...(draft.assetIds.length ? { assetIds: draft.assetIds } : {}),
            ...(draft.submission.tags?.length ? { tags: draft.submission.tags } : {}),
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
    if (!owner?.userId) throw new Error('草稿缺少账号归属。');
    this.owner = Object.freeze({ userId: owner.userId });
    this.database = new CaptureDatabase(name);
  }
  private async ensureSafeDatabase(): Promise<void> {
    if (this.database.isOpen()) return;
    const existingVersion = await new Promise<number>((resolve, reject) => {
      const request = indexedDB.open(this.database.name);
      let absent = false;
      request.onupgradeneeded = () => {
        absent = true;
        request.transaction?.abort();
      };
      request.onsuccess = () => {
        const version = request.result.version;
        request.result.close();
        resolve(version);
      };
      request.onerror = () => {
        if (absent && request.error?.name === 'AbortError') resolve(0);
        else reject(request.error);
      };
    });
    // Dexie stores version 1 as native IndexedDB version 10.
    if (existingVersion > 0 && existingVersion < 30) throw new Error('旧草稿数据库未打开，原始数据已保留。');
    try {
      await this.database.open();
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw new Error('旧草稿数据库未打开，原始数据已保留。');
      throw error;
    }
  }
  private owns(draft: StoredDraft | undefined): boolean {
    return draft?.owner?.userId === this.owner.userId && !('workspaceId' in draft.owner);
  }
  private requireOwner(draft: StoredDraft) {
    if (!this.owns(draft)) throw new Error('草稿账号归属不匹配，原始草稿已保留。');
  }
  close() {
    this.database.close();
  }
  // 旧指纹和不完整附件记录不参与恢复，原始记录保持不变。
  private async current(draft: StoredDraft | undefined): Promise<CaptureDraft | undefined> {
    if (!this.owns(draft)) return undefined;
    supported(draft);
    if (!draft || !Array.isArray(draft.completedUploads)) return undefined;
    if (
      draft.uploads.some(upload => !upload.file) ||
      draft.completedUploads.some(upload => !upload.file) ||
      draft.assetIds.some(id => !draft.completedUploads!.some(upload => upload.assetId === id))
    )
      return undefined;
    return draft.savedFingerprint === (await fingerprint(draft)) ? draft : undefined;
  }
  async get(id: string): Promise<CaptureDraft | undefined> {
    await this.ensureSafeDatabase();
    return this.current(await this.database.drafts.get(id));
  }
  async latest(): Promise<CaptureDraft | undefined> {
    await this.ensureSafeDatabase();
    const drafts = await this.database.drafts
      .where('[owner.userId+updatedAt]')
      .between([this.owner.userId, Dexie.minKey], [this.owner.userId, Dexie.maxKey])
      .reverse()
      .toArray();
    for (const draft of drafts) {
      const current = await this.current(draft);
      if (current) return current;
    }
    return undefined;
  }
  async save(draft: CaptureDraft): Promise<CaptureDraft> {
    await this.ensureSafeDatabase();
    this.requireOwner(draft);
    supported(draft);
    const forked = forkDraft(draft);
    const [digest, forkDigest] = await Promise.all([fingerprint(draft), fingerprint(forked)]);
    return this.database.transaction('rw', this.database.drafts, async () => {
      const current = await this.database.drafts.get(draft.id);
      if (current) {
        this.requireOwner(current);
        supported(current);
        if (!(await Dexie.waitFor(this.current(current)))) throw new Error('旧草稿不受支持，原始草稿已保留。');
      }
      if (current && comparable(current) === comparable(draft)) return { ...current, savedFingerprint: digest };
      // 草稿已被其他标签页删除时，未变内容无需重存；有改动的旧草稿会换新 ID，避免复用已删除记录。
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
  /** 服务器明确拒绝时，只解冻这次提交的请求，保留期间产生的新改动。 */
  async releaseRejected(
    submitted: CaptureDraft,
    isCurrent: () => boolean = () => true,
    invalidateAssets = false,
  ): Promise<CaptureDraft | undefined> {
    await this.ensureSafeDatabase();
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
        if (current) {
          this.requireOwner(current);
          supported(current);
          if (!(await Dexie.waitFor(this.current(current)))) throw new Error('旧草稿不受支持，原始草稿已保留。');
        }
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
    await this.ensureSafeDatabase();
    try {
      return await this.database.transaction('rw', this.database.drafts, async () => {
        const current = await this.database.drafts.get(id);
        if (!this.owns(current)) return false;
        supported(current);
        if (!current || current.updatedAt !== updatedAt || !(await Dexie.waitFor(this.current(current)))) return false;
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
