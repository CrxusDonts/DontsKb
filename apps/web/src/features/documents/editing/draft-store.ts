import {
  type ContentSchemaVersion,
  type EditorDocument,
  migrateEditorDocument,
  SUPPORTED_CONTENT_SCHEMA_VERSIONS,
} from '@dontskb/editor';
import Dexie, { type Table } from 'dexie';
import { platformStorageName } from '../../../platform/storage-scope';

export interface DocumentDraft {
  sessionId?: string;
  documentId: string;
  baseRevision: number;
  draftRevision: string;
  content: EditorDocument;
  contentSchemaVersion?: ContentSchemaVersion;
  title?: string;
  updatedAt: number;
}

type StoredDocumentDraft = Omit<DocumentDraft, 'content' | 'contentSchemaVersion'> & {
  content: unknown;
  contentSchemaVersion?: number;
};

export class UnsupportedDraftContentVersionError extends Error {
  constructor(
    readonly documentId: string,
    readonly contentSchemaVersion: number,
  ) {
    super(`The local draft uses unsupported content schema version ${contentSchemaVersion}.`);
    this.name = 'UnsupportedDraftContentVersionError';
  }
}

export interface DraftRepository {
  list?(documentId: string): Promise<DocumentDraft[]>;
  get(documentId: string): Promise<DocumentDraft | undefined>;
  put(draft: DocumentDraft): Promise<void>;
  delete(documentId: string, draftRevision: string): Promise<boolean>;
  rebase(documentId: string, draftRevision: string, baseRevision: number): Promise<boolean>;
}

class DraftDatabase extends Dexie {
  drafts!: Table<StoredDocumentDraft, string>;
  sessions!: Table<StoredDocumentDraft, [string, string]>;

  constructor(databaseName: string) {
    super(databaseName);
    this.version(1).stores({ drafts: 'documentId' });
    this.version(2).stores({ drafts: 'documentId', sessions: '[documentId+sessionId], documentId' });
  }
}

export class DraftStore implements DraftRepository {
  private readonly database: DraftDatabase;

  constructor(databaseName = platformStorageName('dontskb-document-drafts')) {
    this.database = new DraftDatabase(databaseName);
  }

  async list(documentId: string): Promise<DocumentDraft[]> {
    const legacy = await this.database.drafts.get(documentId);
    const sessions = await this.database.sessions.where('documentId').equals(documentId).toArray();
    return [...(legacy === undefined ? [] : [legacy]), ...sessions]
      .sort((a, b) => a.updatedAt - b.updatedAt)
      .map(draft => {
        const version = draft.contentSchemaVersion ?? 1;
        if (!SUPPORTED_CONTENT_SCHEMA_VERSIONS.some(v => v === version)) {
          throw new UnsupportedDraftContentVersionError(documentId, version);
        }
        return { ...draft, ...migrateEditorDocument(draft.content, version) };
      });
  }

  async get(documentId: string): Promise<DocumentDraft | undefined> {
    return (await this.list(documentId))[0];
  }

  async put(draft: DocumentDraft): Promise<void> {
    const migrated = migrateEditorDocument(draft.content, draft.contentSchemaVersion ?? 1);
    await this.database.transaction('rw', this.database.drafts, this.database.sessions, async () => {
      const current =
        draft.sessionId === undefined
          ? await this.database.drafts.get(draft.documentId)
          : await this.database.sessions.get([draft.documentId, draft.sessionId]);
      const currentVersion = current?.contentSchemaVersion;
      if (
        currentVersion !== undefined &&
        !SUPPORTED_CONTENT_SCHEMA_VERSIONS.some(version => version === currentVersion)
      ) {
        throw new UnsupportedDraftContentVersionError(draft.documentId, currentVersion);
      }
      if (draft.sessionId === undefined) await this.database.drafts.put({ ...draft, ...migrated });
      else await this.database.sessions.put({ ...draft, ...migrated });
    });
  }

  private mutate(documentId: string, draftRevision: string, baseRevision?: number): Promise<boolean> {
    return this.database.transaction('rw', this.database.drafts, this.database.sessions, async () => {
      const legacy = await this.database.drafts.get(documentId);
      const current =
        legacy?.draftRevision === draftRevision
          ? legacy
          : await this.database.sessions
              .where('documentId')
              .equals(documentId)
              .filter(draft => draft.draftRevision === draftRevision)
              .first();
      if (current === undefined) return false;
      const version = current.contentSchemaVersion ?? 1;
      if (!SUPPORTED_CONTENT_SCHEMA_VERSIONS.some(v => v === version)) {
        throw new UnsupportedDraftContentVersionError(documentId, version);
      }
      if (current.sessionId === undefined) {
        if (baseRevision === undefined) await this.database.drafts.delete(documentId);
        else await this.database.drafts.put({ ...current, baseRevision });
      } else {
        if (baseRevision === undefined) await this.database.sessions.delete([documentId, current.sessionId]);
        else await this.database.sessions.put({ ...current, baseRevision });
      }
      return true;
    });
  }

  rebase(documentId: string, draftRevision: string, baseRevision: number): Promise<boolean> {
    return this.mutate(documentId, draftRevision, baseRevision);
  }

  delete(documentId: string, draftRevision: string): Promise<boolean> {
    return this.mutate(documentId, draftRevision);
  }
}
