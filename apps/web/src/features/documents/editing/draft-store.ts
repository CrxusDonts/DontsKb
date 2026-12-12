import {
  type ContentSchemaVersion,
  type EditorDocument,
  CURRENT_CONTENT_SCHEMA_VERSION,
  parseVersionedDocument,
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
    const sessions = await this.database.sessions.where('documentId').equals(documentId).toArray();
    return sessions
      .filter(
        draft =>
          draft.contentSchemaVersion !== undefined && draft.contentSchemaVersion >= CURRENT_CONTENT_SCHEMA_VERSION,
      )
      .sort((a, b) => a.updatedAt - b.updatedAt)
      .map(draft => {
        const version = draft.contentSchemaVersion!;
        if (!SUPPORTED_CONTENT_SCHEMA_VERSIONS.some(v => v === version)) {
          throw new UnsupportedDraftContentVersionError(documentId, version);
        }
        return {
          ...draft,
          content: parseVersionedDocument(draft.content, version),
          contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
        };
      });
  }

  async get(documentId: string): Promise<DocumentDraft | undefined> {
    return (await this.list(documentId))[0];
  }

  async put(draft: DocumentDraft): Promise<void> {
    if (!draft.sessionId || draft.contentSchemaVersion !== CURRENT_CONTENT_SCHEMA_VERSION) {
      throw new Error('A current-version session draft is required.');
    }
    const sessionId = draft.sessionId;
    const content = parseVersionedDocument(draft.content, draft.contentSchemaVersion);
    await this.database.transaction('rw', this.database.sessions, async () => {
      const current = await this.database.sessions.get([draft.documentId, sessionId]);
      if (current && current.contentSchemaVersion !== CURRENT_CONTENT_SCHEMA_VERSION) {
        throw new UnsupportedDraftContentVersionError(draft.documentId, current.contentSchemaVersion ?? 0);
      }
      await this.database.sessions.put({ ...draft, content });
    });
  }

  private mutate(documentId: string, draftRevision: string, baseRevision?: number): Promise<boolean> {
    return this.database.transaction('rw', this.database.sessions, async () => {
      const current = await this.database.sessions
        .where('documentId')
        .equals(documentId)
        .filter(draft => draft.draftRevision === draftRevision)
        .first();
      if (
        current === undefined ||
        !current.sessionId ||
        current.contentSchemaVersion !== CURRENT_CONTENT_SCHEMA_VERSION
      )
        return false;
      if (baseRevision === undefined) await this.database.sessions.delete([documentId, current.sessionId]);
      else await this.database.sessions.put({ ...current, baseRevision });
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
