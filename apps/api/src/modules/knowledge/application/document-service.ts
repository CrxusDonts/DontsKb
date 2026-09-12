import { type ContentSchemaVersion, type EditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';
import { randomUUID } from 'node:crypto';

import { Document, RevisionConflictError, type DocumentSnapshot } from '../domain/document';
import type { DocumentRepository } from '../domain/document-repository';
import {
  assertValidTreeMove,
  hasManualSiblingOrder,
  normalizeSiblingOrder,
  orderDocumentSiblings,
  type DocumentTreeItem,
} from '../domain/document-tree';
import { DocumentNotFoundError, InvalidDocumentMoveError } from './knowledge-errors';
import type { DocumentWrite, DocumentWritePort } from './document-write-port';

export type CreateDocumentInput = {
  id: DocumentId;
  title: string;
  content: EditorDocument;
  contentSchemaVersion?: ContentSchemaVersion;
  parentId?: DocumentId | null;
  now: Date;
};

export type UpdateDocumentInput = {
  baseRevision: number;
  now: Date;
  title?: string;
  content?: EditorDocument;
  contentSchemaVersion?: ContentSchemaVersion;
};

export type MoveDocumentInput = {
  baseRevision: number;
  targetParentId: DocumentId | null;
  beforeDocumentId: DocumentId | null;
  now: Date;
};

export type DocumentLifecycleInput = {
  baseRevision: number;
  now: Date;
};

export type TrashedDocumentTreeItem = DocumentTreeItem & { trashedAt: Date };

function prepareWrite(
  document: Document,
  expectedRevision: number | null,
  history?: DocumentWrite['history'],
): DocumentWrite {
  return {
    document,
    expectedRevision,
    ...(history === undefined ? {} : { history }),
  };
}

function prepareSiblingRepairs(
  originals: readonly DocumentSnapshot[],
  ordered: readonly DocumentSnapshot[],
  now: Date,
): DocumentWrite[] {
  const previous = new Map(originals.map(({ id, sortOrder, manualSortOrder }) => [id, { sortOrder, manualSortOrder }]));
  return ordered.flatMap(snapshot => {
    const before = previous.get(snapshot.id);
    if (before?.sortOrder === snapshot.sortOrder && before.manualSortOrder === snapshot.manualSortOrder) {
      return [];
    }
    const document = Document.hydrate(snapshot);
    document.move({
      parentId: snapshot.parentId,
      sortOrder: snapshot.sortOrder,
      manualSortOrder: snapshot.manualSortOrder,
      baseRevision: snapshot.revision,
      now,
    });
    return [prepareWrite(document, snapshot.revision)];
  });
}

function toTreeItem(snapshot: DocumentSnapshot): DocumentTreeItem {
  const { id, workspaceId, title, parentId, sortOrder, manualSortOrder, revision, status, updatedAt } = snapshot;
  return { id, workspaceId, title, parentId, sortOrder, manualSortOrder, revision, status, updatedAt };
}

export class DocumentService {
  constructor(
    private readonly documents: DocumentRepository,
    private readonly writer: DocumentWritePort,
  ) {}

  async create(actor: ActorContext, input: CreateDocumentInput): Promise<DocumentSnapshot> {
    return this.writer.mutateTree(actor.workspaceId, documents => {
      const parentId = input.parentId ?? null;
      if (parentId !== null && !documents.some(document => document.id === parentId)) {
        throw new DocumentNotFoundError(parentId);
      }
      const currentSiblings = documents.filter(document => document.parentId === parentId);
      const manualSortOrder = hasManualSiblingOrder(currentSiblings);
      const siblings = manualSortOrder
        ? normalizeSiblingOrder(currentSiblings)
        : orderDocumentSiblings(currentSiblings);
      const document = Document.create({
        ...input,
        workspaceId: actor.workspaceId,
        parentId,
        sortOrder: manualSortOrder ? generateKeyBetween(siblings.at(-1)?.sortOrder ?? null, null) : 'a0',
        manualSortOrder,
      });
      return {
        document: document.snapshot(),
        writes: [
          ...prepareSiblingRepairs(documents, siblings, input.now),
          prepareWrite(document, null, {
            actorId: actor.userId,
            source: 'web',
            reason: 'initial',
            now: input.now,
          }),
        ],
      };
    });
  }

  async get(actor: ActorContext, id: DocumentId): Promise<DocumentSnapshot> {
    return (await this.requireDocument(actor, id)).snapshot();
  }

  async listTree(actor: ActorContext): Promise<readonly DocumentTreeItem[]> {
    const documents = (await this.documents.listActive(actor.workspaceId)).map(document =>
      toTreeItem(document.snapshot()),
    );
    const ids = new Set(documents.map(document => document.id));
    const childrenByParent = new Map<DocumentId | null, DocumentTreeItem[]>();

    for (const document of documents) {
      const parentId = document.parentId !== null && ids.has(document.parentId) ? document.parentId : null;
      const children = childrenByParent.get(parentId) ?? [];
      children.push(document);
      childrenByParent.set(parentId, children);
    }
    for (const [parentId, children] of childrenByParent) {
      childrenByParent.set(parentId, orderDocumentSiblings(children));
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

  async listTrash(actor: ActorContext): Promise<readonly TrashedDocumentTreeItem[]> {
    return (await this.documents.listTrashed(actor.workspaceId)).map(document => {
      const snapshot = document.snapshot();
      if (snapshot.trashedAt === null) {
        throw new Error(`Trashed document ${snapshot.id} is missing its deletion time.`);
      }
      return { ...toTreeItem(snapshot), trashedAt: snapshot.trashedAt };
    });
  }

  async trash(actor: ActorContext, id: DocumentId, input: DocumentLifecycleInput): Promise<DocumentSnapshot> {
    return this.writer.mutateTree(
      actor.workspaceId,
      documents => {
        const current = documents.find(document => document.id === id && document.status === 'active');
        if (current === undefined) throw new DocumentNotFoundError(id);
        if (current.revision !== input.baseRevision)
          throw new RevisionConflictError(input.baseRevision, current.revision);

        const selectedIds = collectDescendantIds(
          id,
          documents.filter(document => document.status === 'active'),
        );
        const batchId = randomUUID();
        const writes = documents.flatMap(snapshot => {
          if (!selectedIds.has(snapshot.id)) return [];
          const document = Document.hydrate(snapshot);
          document.moveToTrash({ batchId, baseRevision: snapshot.revision, now: input.now });
          return [prepareWrite(document, snapshot.revision)];
        });
        const selected = writes.find(write => write.document.snapshot().id === id);
        if (selected === undefined) throw new DocumentNotFoundError(id);
        return { document: selected.document.snapshot(), writes };
      },
      { includeTrashed: true },
    );
  }

  async restoreFromTrash(
    actor: ActorContext,
    id: DocumentId,
    input: DocumentLifecycleInput,
  ): Promise<DocumentSnapshot> {
    return this.writer.mutateTree(
      actor.workspaceId,
      documents => {
        const current = documents.find(document => document.id === id && document.status === 'trashed');
        if (current === undefined) throw new DocumentNotFoundError(id);
        if (current.revision !== input.baseRevision)
          throw new RevisionConflictError(input.baseRevision, current.revision);
        if (current.trashBatchId === null) throw new Error(`Trashed document ${id} is missing its lifecycle batch.`);

        const sameBatch = documents.filter(
          document => document.status === 'trashed' && document.trashBatchId === current.trashBatchId,
        );
        const selectedIds = collectDescendantIds(id, sameBatch);
        const activeIds = new Set(
          documents.filter(document => document.status === 'active').map(document => document.id),
        );
        const parentAvailable = current.parentId !== null && activeIds.has(current.parentId);
        const restoredRootParentId = parentAvailable ? current.parentId : null;
        const activeSiblings = documents.filter(
          document => document.status === 'active' && document.parentId === restoredRootParentId,
        );
        const targetUsesManualOrder = hasManualSiblingOrder(activeSiblings);
        const orderedSiblings = targetUsesManualOrder
          ? normalizeSiblingOrder(activeSiblings)
          : orderDocumentSiblings(activeSiblings);
        const restoredRootSortOrder = targetUsesManualOrder
          ? generateKeyBetween(orderedSiblings.at(-1)?.sortOrder ?? null, null)
          : 'a0';
        const siblingRepairs = targetUsesManualOrder
          ? prepareSiblingRepairs(documents, orderedSiblings, input.now)
          : [];
        const lifecycleWrites = documents.flatMap(snapshot => {
          if (!selectedIds.has(snapshot.id)) return [];
          const document = Document.hydrate(snapshot);
          document.restoreFromTrash({
            parentId: snapshot.id === id ? restoredRootParentId : snapshot.parentId,
            sortOrder: snapshot.id === id ? restoredRootSortOrder : snapshot.sortOrder,
            manualSortOrder: snapshot.id === id ? targetUsesManualOrder : snapshot.manualSortOrder,
            baseRevision: snapshot.revision,
            now: input.now,
          });
          return [prepareWrite(document, snapshot.revision)];
        });
        const selected = lifecycleWrites.find(write => write.document.snapshot().id === id);
        if (selected === undefined) throw new DocumentNotFoundError(id);
        return { document: selected.document.snapshot(), writes: [...siblingRepairs, ...lifecycleWrites] };
      },
      { includeTrashed: true },
    );
  }

  async update(actor: ActorContext, id: DocumentId, input: UpdateDocumentInput): Promise<DocumentSnapshot> {
    const current = await this.requireDocument(actor, id);
    const document = Document.hydrate(current.snapshot());
    document.update(input);

    return this.persist(document, input.baseRevision, {
      actorId: actor.userId,
      source: 'web',
      reason: 'interval',
      now: input.now,
    });
  }

  async move(actor: ActorContext, id: DocumentId, input: MoveDocumentInput): Promise<DocumentSnapshot> {
    return this.writer.mutateTree(actor.workspaceId, documents => {
      const current = documents.find(document => document.id === id);
      if (current === undefined) {
        throw new DocumentNotFoundError(id);
      }
      if (input.targetParentId !== null && !documents.some(document => document.id === input.targetParentId)) {
        throw new DocumentNotFoundError(input.targetParentId);
      }
      assertValidTreeMove({
        documentId: id,
        targetParentId: input.targetParentId,
        documents,
      });

      const targetGroup = documents.filter(document => document.parentId === input.targetParentId);
      const targetUsesManualOrder = hasManualSiblingOrder(targetGroup);
      const targetSiblingsBeforeMove = documents.filter(
        document => document.id !== id && document.parentId === input.targetParentId,
      );
      const targetSiblings = targetUsesManualOrder
        ? normalizeSiblingOrder(targetSiblingsBeforeMove).map(sibling => ({ ...sibling, manualSortOrder: true }))
        : (() => {
            const ordered = orderDocumentSiblings(targetSiblingsBeforeMove);
            const keys = generateNKeysBetween(null, null, ordered.length);
            return ordered.map((sibling, index) => ({
              ...sibling,
              sortOrder: keys[index]!,
              manualSortOrder: true,
            }));
          })();
      const beforeIndex =
        input.beforeDocumentId === null
          ? targetSiblings.length
          : targetSiblings.findIndex(document => document.id === input.beforeDocumentId);
      if (beforeIndex === -1) {
        throw new InvalidDocumentMoveError(input.beforeDocumentId!);
      }
      const previousKey = beforeIndex === 0 ? null : (targetSiblings[beforeIndex - 1]?.sortOrder ?? null);
      const nextKey = targetSiblings[beforeIndex]?.sortOrder ?? null;
      const document = Document.hydrate(current);
      document.move({
        parentId: input.targetParentId,
        sortOrder: generateKeyBetween(previousKey, nextKey),
        manualSortOrder: true,
        baseRevision: input.baseRevision,
        now: input.now,
      });

      return {
        document: document.snapshot(),
        writes: [
          ...prepareSiblingRepairs(documents, targetSiblings, input.now),
          prepareWrite(document, input.baseRevision),
        ],
      };
    });
  }

  private async persist(
    document: Document,
    expectedRevision: number | null,
    history?: DocumentWrite['history'],
  ): Promise<DocumentSnapshot> {
    const snapshot = document.snapshot();
    await this.writer.persist(prepareWrite(document, expectedRevision, history));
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

function collectDescendantIds(rootId: DocumentId, documents: readonly DocumentSnapshot[]): Set<DocumentId> {
  const childrenByParent = new Map<DocumentId, DocumentId[]>();
  for (const document of documents) {
    if (document.parentId === null) continue;
    const children = childrenByParent.get(document.parentId) ?? [];
    children.push(document.id);
    childrenByParent.set(document.parentId, children);
  }
  const selected = new Set<DocumentId>();
  const pending = [rootId];
  while (pending.length > 0) {
    const currentId = pending.pop()!;
    if (selected.has(currentId)) continue;
    selected.add(currentId);
    pending.push(...(childrenByParent.get(currentId) ?? []));
  }
  return selected;
}
