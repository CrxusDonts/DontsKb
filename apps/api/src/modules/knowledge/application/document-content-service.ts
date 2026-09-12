import { extractAssetReferences, parseEditorDocument, type ContentOperation } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { z } from 'zod';
import type { DocumentRepository } from '../domain/document-repository';
import type { DocumentSnapshot } from '../domain/document';
import { DocumentNotFoundError, RevisionConflictError } from './knowledge-errors';
import { contentEditsSchema, convertContentEdits, type ContentEdit, type ContentEditWarning } from './content-edits';
import { ContentProtocolError, parseContentInput } from './content-protocol-errors';
import {
  readContentView,
  contentViewBlockRows,
  type ContentSnapshot,
  type ContentViewOptions,
  type ContentViewResult,
} from './content-view';

export const contentCompileInputSchema = z
  .object({
    baseRevision: z.number().int().positive(),
    title: z.string().optional(),
    edits: contentEditsSchema.optional(),
  })
  .strict()
  .refine(input => (input.edits?.length ?? 0) > 0 || input.title !== undefined, {
    message: 'Provide at least one edit or a new title.',
  });

export type ContentCompileInput = z.input<typeof contentCompileInputSchema>;
export type ContentReadResult = ContentViewResult & {
  contentSchemaVersion: number;
  hasMore: boolean;
  assetReferences: { assetId: string; blockId: string }[];
};
export type ContentCompileOutput = {
  documentId: DocumentId;
  baseRevision: number;
  contentSchemaVersion: number;
  title: string | null;
  operations: ContentOperation[];
  warnings: ContentEditWarning[];
};

export class DocumentContentService {
  constructor(private readonly documents: DocumentRepository) {}

  private async activeSnapshot(actor: ActorContext, documentId: DocumentId): Promise<DocumentSnapshot> {
    const document = await this.documents.findById(actor.workspaceId, documentId);
    if (document === null || document.snapshot().status !== 'active') throw new DocumentNotFoundError(documentId);
    return document.snapshot();
  }

  async read(actor: ActorContext, documentId: DocumentId, options: ContentViewOptions): Promise<ContentReadResult> {
    const snapshot = await this.activeSnapshot(actor, documentId);
    const source: ContentSnapshot = {
      documentId,
      revision: snapshot.revision,
      title: snapshot.title,
      content: snapshot.content,
    };
    const result = readContentView(source, options);
    const references = extractAssetReferences(this.referenceScope(snapshot, options, result));
    return {
      ...result,
      contentSchemaVersion: snapshot.contentSchemaVersion,
      hasMore: result.nextCursor !== null,
      assetReferences: [...references],
    };
  }

  /** References for exactly the content this response presents: a selected subtree, the returned block page, or the whole document. */
  private referenceScope(snapshot: DocumentSnapshot, options: ContentViewOptions, result: ContentViewResult) {
    if (result.items !== undefined)
      return parseEditorDocument({ type: 'doc', content: result.items.map(row => row.block) });
    const rows = readSelection(snapshot.content, options.blockId);
    if (rows) return rows;
    return parseEditorDocument(snapshot.content);
  }

  async compile(
    actor: ActorContext,
    documentId: DocumentId,
    input: ContentCompileInput,
  ): Promise<ContentCompileOutput> {
    const parsed = parseContentInput(contentCompileInputSchema, input);
    const snapshot = await this.activeSnapshot(actor, documentId);
    if (parsed.baseRevision !== snapshot.revision)
      throw new RevisionConflictError(parsed.baseRevision, snapshot.revision);
    const edits: ContentEdit[] = parsed.edits ?? [];
    const converted = convertContentEdits(snapshot.content, edits);
    if (converted.operations.length === 0 && parsed.title === undefined) {
      throw new ContentProtocolError('invalid_arguments', {
        reason: 'empty_change',
        message: 'These edits reproduce the stored content exactly; state the intended change or a new title.',
      });
    }
    return {
      documentId,
      baseRevision: parsed.baseRevision,
      contentSchemaVersion: snapshot.contentSchemaVersion,
      title: parsed.title ?? null,
      operations: converted.operations,
      warnings: converted.warnings,
    };
  }
}

function readSelection(content: unknown, blockId: string | undefined): ReturnType<typeof parseEditorDocument> | null {
  if (blockId === undefined) return null;
  const rows = contentViewBlockRows(content);
  const selected = rows.find(row => row.blockId === blockId);
  return selected ? parseEditorDocument({ type: 'doc', content: [selected.block] }) : null;
}
