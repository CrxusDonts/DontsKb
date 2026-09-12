import { contentOperationsSchema, type ContentSchemaVersion, type EditorBlock } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { z } from 'zod';
import type { DocumentRepository } from '../domain/document-repository';
import { normalizeDocumentTitle } from '../domain/document-title';
import { BlockNotFoundError } from './document-changes-errors';
import type { DocumentChangeRequest, DocumentChangesPort } from './document-changes-port';
import { DocumentNotFoundError } from './knowledge-errors';

export const documentChangeRequestSchema = z
  .object({
    baseRevision: z.number().int().positive(),
    idempotencyKey: z.uuid(),
    operations: contentOperationsSchema,
    title: z.string().optional(),
  })
  .strict()
  .refine(
    ({ operations, title }) => operations.length > 0 || title !== undefined,
    'Changes require an operation or a title.',
  )
  .transform(
    ({ title, ...request }): DocumentChangeRequest => ({ ...request, ...(title === undefined ? {} : { title }) }),
  );

export type DocumentBlockRead = {
  documentId: DocumentId;
  revision: number;
  contentSchemaVersion: ContentSchemaVersion;
  items: { blockId: string; parentBlockId: string | null; block: EditorBlock }[];
};

export class DocumentChangesService {
  constructor(
    private readonly documents: DocumentRepository,
    private readonly writer: DocumentChangesPort,
  ) {}

  change(actor: ActorContext, documentId: DocumentId, request: DocumentChangeRequest, preview: boolean, now: Date) {
    const parsed = documentChangeRequestSchema.parse(request);
    if (parsed.title !== undefined) normalizeDocumentTitle(parsed.title);
    return this.writer.change({
      workspaceId: actor.workspaceId,
      actorId: actor.userId,
      documentId,
      request: parsed,
      preview,
      now,
    });
  }

  async blocks(actor: ActorContext, documentId: DocumentId, blockId?: string): Promise<DocumentBlockRead> {
    const document = await this.documents.findById(actor.workspaceId, documentId);
    if (document === null || document.snapshot().status !== 'active') throw new DocumentNotFoundError(documentId);
    const snapshot = document.snapshot();
    const items: DocumentBlockRead['items'] = [];
    const visit = (node: EditorBlock, parentBlockId: string | null): void => {
      const id = typeof node.attrs?.blockId === 'string' ? node.attrs.blockId : null;
      if (id !== null) items.push({ blockId: id, parentBlockId, block: node });
      for (const child of node.content ?? []) visit(child, id ?? parentBlockId);
    };
    visit(snapshot.content, null);
    if (blockId !== undefined) {
      const selected = items.find(item => item.blockId === blockId);
      if (!selected) throw new BlockNotFoundError(blockId);
      return {
        documentId,
        revision: snapshot.revision,
        contentSchemaVersion: snapshot.contentSchemaVersion,
        items: [selected],
      };
    }
    // Each subtree appears once in the response, avoiding quadratic payload growth.
    return {
      documentId,
      revision: snapshot.revision,
      contentSchemaVersion: snapshot.contentSchemaVersion,
      items: items.filter(item => item.parentBlockId === null),
    };
  }
}
