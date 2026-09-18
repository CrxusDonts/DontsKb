import {
  type ContentSchemaVersion,
  type EditorDocument,
  migrateEditorDocument,
  SUPPORTED_CONTENT_SCHEMA_VERSIONS,
} from '@dontskb/editor';
import Dexie, { type Table } from 'dexie';
import { platformStorageName } from '../../platform/storage-scope';

export interface DocumentDraft {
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
  get(documentId: string): Promise<DocumentDraft | undefined>;
  put(draft: DocumentDraft): Promise<void>;
  delete(documentId: string, draftRevision: string): Promise<boolean>;
  rebase(documentId: string, draftRevision: string, baseRevision: number): Promise<boolean>;
}

class DraftDatabase extends Dexie {
  drafts!: Table<StoredDocumentDraft, string>;

  constructor(databaseName: string) {
    super(databaseName);
    this.version(1).stores({ drafts: 'documentId' });
  }
}

export class DraftStore implements DraftRepository {
  private readonly database: DraftDatabase;

  constructor(databaseName = platformStorageName('dontskb-document-drafts')) {
    this.database = new DraftDatabase(databaseName);
  }

  async get(documentId: string): Promise<DocumentDraft | undefined> {
    const draft = await this.database.drafts.get(documentId);
    if (draft === undefined) return undefined;
    const storedVersion = draft.contentSchemaVersion ?? 1;
    if (!SUPPORTED_CONTENT_SCHEMA_VERSIONS.some(version => version === storedVersion)) {
      throw new UnsupportedDraftContentVersionError(documentId, storedVersion);
    }
    const migrated = migrateEditorDocument(draft.content, storedVersion);
    return { ...draft, ...migrated };
  }

  async put(draft: DocumentDraft): Promise<void> {
    const migrated = migrateEditorDocument(draft.content, draft.contentSchemaVersion ?? 1);
    await this.database.transaction('rw', this.database.drafts, async () => {
      const current = await this.database.drafts.get(draft.documentId);
      const currentVersion = current?.contentSchemaVersion;
      if (
        currentVersion !== undefined &&
        !SUPPORTED_CONTENT_SCHEMA_VERSIONS.some(version => version === currentVersion)
      ) {
        throw new UnsupportedDraftContentVersionError(draft.documentId, currentVersion);
      }
      await this.database.drafts.put({ ...draft, ...migrated });
    });
  }

  rebase(documentId: string, draftRevision: string, baseRevision: number): Promise<boolean> {
    return this.database.transaction('rw', this.database.drafts, async () => {
      const current = await this.database.drafts.get(documentId);
      if (current?.draftRevision !== draftRevision) {
        return false;
      }

      await this.database.drafts.put({ ...current, baseRevision });
      return true;
    });
  }

  delete(documentId: string, draftRevision: string): Promise<boolean> {
    return this.database.transaction('rw', this.database.drafts, async () => {
      const current = await this.database.drafts.get(documentId);
      if (current?.draftRevision !== draftRevision) {
        return false;
      }

      await this.database.drafts.delete(documentId);
      return true;
    });
  }
}
