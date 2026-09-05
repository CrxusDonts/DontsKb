import { extractInternalDocumentLinks, extractSearchBlocks, type EditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { generateKeyBetween } from 'fractional-indexing';

import { Document, type DocumentSnapshot } from '../domain/document';
import type { DocumentRepository } from '../domain/document-repository';
import { assertValidTreeMove, type DocumentTreeItem } from '../domain/document-tree';
import { DocumentNotFoundError, InvalidDocumentMoveError } from './knowledge-errors';
import type { DocumentWritePort } from './document-write-port';

export type CreateDocumentInput = {
  id: DocumentId;
  title: string;
  content: EditorDocument;
  parentId?: DocumentId | null;
  now: Date;
};

export type UpdateDocumentInput = {
  baseRevision: number;
  now: Date;
  title?: string;
  content?: EditorDocument;
};

export type MoveDocumentInput = {
  baseRevision: number;
  targetParentId: DocumentId | null;
  beforeDocumentId: DocumentId | null;
  now: Date;
};

function compareSortOrder(left: DocumentTreeItem, right: DocumentTreeItem): number {
  if (left.sortOrder < right.sortOrder) {
    return -1;
  }
  if (left.sortOrder > right.sortOrder) {
    return 1;
  }
  return 0;
}

function toTreeItem(snapshot: DocumentSnapshot): DocumentTreeItem {
  const { id, workspaceId, title, parentId, sortOrder, revision, status, updatedAt } = snapshot;
  return { id, workspaceId, title, parentId, sortOrder, revision, status, updatedAt };
}

export class DocumentService {
  constructor(
    private readonly documents: DocumentRepository,
    private readonly writer: DocumentWritePort,
  ) {}

  async create(actor: ActorContext, input: CreateDocumentInput): Promise<DocumentSnapshot> {
    const parentId = input.parentId ?? null;
    if (parentId !== null) {
      await this.requireDocument(actor, parentId);
    }
    const siblings = (await this.documents.listActive(actor.workspaceId))
      .map((document) => document.snapshot())
      .filter((document) => document.parentId === parentId)
      .sort(compareSortOrder);
    const document = Document.create({
      ...input,
      workspaceId: actor.workspaceId,
      parentId,
      sortOrder: generateKeyBetween(siblings.at(-1)?.sortOrder ?? null, null),
    });
    return this.persist(document, null);
  }

  async get(actor: ActorContext, id: DocumentId): Promise<DocumentSnapshot> {
    return (await this.requireDocument(actor, id)).snapshot();
  }

  async listTree(actor: ActorContext): Promise<readonly DocumentTreeItem[]> {
    const documents = (await this.documents.listActive(actor.workspaceId))
      .map((document) => toTreeItem(document.snapshot()));
    const ids = new Set(documents.map((document) => document.id));
    const childrenByParent = new Map<DocumentId | null, DocumentTreeItem[]>();

    for (const document of documents) {
      const parentId = document.parentId !== null && ids.has(document.parentId) ? document.parentId : null;
      const children = childrenByParent.get(parentId) ?? [];
      children.push(document);
      childrenByParent.set(parentId, children);
    }
    for (const children of childrenByParent.values()) {
      children.sort(compareSortOrder);
    }

    const tree: DocumentTreeItem[] = [];
    const visited = new Set<DocumentId>();
    const visit = (parentId: DocumentId | null): void => {
      for (const document of childrenByParent.get(parentId) ?? []) {
        if (visited.has(document.id)) {
          continue;
        }
        visited.add(document.id);
        tree.push(document);
        visit(document.id);
      }
    };
    visit(null);
    for (const document of documents) {
      if (!visited.has(document.id)) {
        visited.add(document.id);
        tree.push(document);
        visit(document.id);
      }
    }
    return tree;
  }

  async update(actor: ActorContext, id: DocumentId, input: UpdateDocumentInput): Promise<DocumentSnapshot> {
    const current = await this.requireDocument(actor, id);
    const document = Document.hydrate(current.snapshot());
    document.update(input);

    return this.persist(document, input.baseRevision);
  }

  async move(actor: ActorContext, id: DocumentId, input: MoveDocumentInput): Promise<DocumentSnapshot> {
    const activeDocuments = await this.documents.listActive(actor.workspaceId);
    const documents = activeDocuments.map((document) => document.snapshot());
    const current = documents.find((document) => document.id === id);
    if (current === undefined) {
      throw new DocumentNotFoundError(id);
    }
    if (input.targetParentId !== null && !documents.some((document) => document.id === input.targetParentId)) {
      throw new DocumentNotFoundError(input.targetParentId);
    }
    assertValidTreeMove({
      documentId: id,
      targetParentId: input.targetParentId,
      documents,
    });

    const targetSiblings = documents
      .filter((document) => document.id !== id && document.parentId === input.targetParentId)
      .sort(compareSortOrder);
    const beforeIndex = input.beforeDocumentId === null
      ? targetSiblings.length
      : targetSiblings.findIndex((document) => document.id === input.beforeDocumentId);
    if (beforeIndex === -1) {
      throw new InvalidDocumentMoveError(input.beforeDocumentId!);
    }
    const previousKey = beforeIndex === 0 ? null : targetSiblings[beforeIndex - 1]?.sortOrder ?? null;
    const nextKey = targetSiblings[beforeIndex]?.sortOrder ?? null;
    const document = Document.hydrate(current);
    document.move({
      parentId: input.targetParentId,
      sortOrder: generateKeyBetween(previousKey, nextKey),
      baseRevision: input.baseRevision,
      now: input.now,
    });

    return this.persist(document, input.baseRevision);
  }

  private async persist(document: Document, expectedRevision: number | null): Promise<DocumentSnapshot> {
    const snapshot = document.snapshot();
    await this.writer.persist({
      document,
      expectedRevision,
      links: extractInternalDocumentLinks(snapshot.content),
      searchBlocks: extractSearchBlocks(snapshot.content),
    });
    return snapshot;
  }

  private async requireDocument(actor: ActorContext, id: DocumentId): Promise<Document> {
    const document = await this.documents.findById(actor.workspaceId, id);
    if (document === null) {
      throw new DocumentNotFoundError(id);
    }
    return document;
  }
}
