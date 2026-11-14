import type { DocumentDraft, DraftRepository } from '../../src/features/documents/editing/draft-store';

export class MemoryDraftRepository implements DraftRepository {
  private readonly drafts = new Map<string, DocumentDraft>();
  failPut = false;

  async get(documentId: string): Promise<DocumentDraft | undefined> {
    return this.drafts.get(documentId);
  }

  async put(draft: DocumentDraft): Promise<void> {
    if (this.failPut) {
      throw new Error('IndexedDB write failed');
    }
    this.drafts.set(draft.documentId, draft);
  }

  async rebase(documentId: string, draftRevision: string, baseRevision: number): Promise<boolean> {
    const current = this.drafts.get(documentId);
    if (current?.draftRevision !== draftRevision) {
      return false;
    }
    this.drafts.set(documentId, { ...current, baseRevision });
    return true;
  }

  async delete(documentId: string, draftRevision: string): Promise<boolean> {
    const current = this.drafts.get(documentId);
    if (current?.draftRevision !== draftRevision) {
      return false;
    }
    return this.drafts.delete(documentId);
  }
}
