import type { EditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';

import { Document, type DocumentSnapshot } from '../domain/document';
import type { DocumentRepository } from '../domain/document-repository';
import { DocumentNotFoundError } from './knowledge-errors';

export type CreateDocumentInput = {
  id: DocumentId;
  title: string;
  content: EditorDocument;
  now: Date;
};

export type UpdateDocumentInput = {
  baseRevision: number;
  now: Date;
  title?: string;
  content?: EditorDocument;
};

export class DocumentService {
  constructor(private readonly documents: DocumentRepository) {}

  async create(actor: ActorContext, input: CreateDocumentInput): Promise<DocumentSnapshot> {
    const document = Document.create({
      ...input,
      workspaceId: actor.workspaceId,
    });
    await this.documents.save(document, null);
    return document.snapshot();
  }

  async get(actor: ActorContext, id: DocumentId): Promise<DocumentSnapshot> {
    return (await this.requireDocument(actor, id)).snapshot();
  }

  async update(actor: ActorContext, id: DocumentId, input: UpdateDocumentInput): Promise<DocumentSnapshot> {
    const document = await this.requireDocument(actor, id);
    if (input.content !== undefined) {
      document.replaceContent({
        content: input.content,
        baseRevision: input.baseRevision,
        now: input.now,
      });
    } else if (input.title !== undefined) {
      document.rename({
        title: input.title,
        baseRevision: input.baseRevision,
        now: input.now,
      });
    } else {
      throw new Error('Document update requires title or content.');
    }

    await this.documents.save(document, input.baseRevision);
    return document.snapshot();
  }

  private async requireDocument(actor: ActorContext, id: DocumentId): Promise<Document> {
    const document = await this.documents.findById(actor.workspaceId, id);
    if (document === null) {
      throw new DocumentNotFoundError(id);
    }
    return document;
  }
}
