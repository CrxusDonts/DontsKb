import type { EditorDocument } from '@dontskb/editor';
import Dexie, { type Table } from 'dexie';

export interface DocumentDraft {
  documentId: string;
  baseRevision: number;
  draftRevision: string;
  content: EditorDocument;
  title?: string;
  updatedAt: number;
}

export interface DraftRepository {
  get(documentId: string): Promise<DocumentDraft | undefined>;
  put(draft: DocumentDraft): Promise<void>;
  delete(documentId: string, draftRevision: string): Promise<boolean>;
  rebase(documentId: string, draftRevision: string, baseRevision: number): Promise<boolean>;
}

class DraftDatabase extends Dexie {
  drafts!: Table<DocumentDraft, string>;

  constructor(databaseName: string) {
    super(databaseName);
    this.version(1).stores({ drafts: 'documentId' });
  }
}

export class DraftStore implements DraftRepository {
  private readonly database: DraftDatabase;

  constructor(databaseName = 'dontskb-document-drafts') {
    this.database = new DraftDatabase(databaseName);
  }

  get(documentId: string): Promise<DocumentDraft | undefined> {
    return this.database.drafts.get(documentId);
  }

  async put(draft: DocumentDraft): Promise<void> {
    await this.database.drafts.put(draft);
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
