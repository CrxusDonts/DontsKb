import { createHash, randomUUID } from 'node:crypto';
import { type ContentSchemaVersion, CURRENT_CONTENT_SCHEMA_VERSION, type EditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';
import { Document, type DocumentSnapshot, RevisionConflictError } from '../domain/document';
import type { DocumentRepository } from '../domain/document-repository';
import {
  assertValidTreeMove,
  type DocumentTreeItem,
  hasManualSiblingOrder,
  normalizeSiblingOrder,
  orderDocumentSiblings,
} from '../domain/document-tree';
import { changeDocumentTree, type DocumentTreeSnapshot } from '../domain/document-tree-state';
import type { DocumentTreeWrite, DocumentWrite, DocumentWritePort } from './document-write-port';
import { DocumentNotFoundError, InvalidDocumentMoveError } from './knowledge-errors';

export type CreateDocumentInput = {
  id: DocumentId;
  operationId?: string;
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
  originals: readonly DocumentTreeSnapshot[],
  ordered: readonly DocumentTreeSnapshot[],
  now: Date,
): DocumentTreeWrite[] {
  const previous = new Map(originals.map(({ id, sortOrder, manualSortOrder }) => [id, { sortOrder, manualSortOrder }]));
  return ordered.flatMap(snapshot => {
    const before = previous.get(snapshot.id);
    if (before?.sortOrder === snapshot.sortOrder && before.manualSortOrder === snapshot.manualSortOrder) {
      return [];
    }
    const tree = changeDocumentTree(
      snapshot,
      { parentId: snapshot.parentId, sortOrder: snapshot.sortOrder, manualSortOrder: snapshot.manualSortOrder },
      snapshot.revision,
      now,
    );
    return [{ tree, expectedRevision: snapshot.revision }];
  });
}

function toTreeItem(snapshot: DocumentTreeSnapshot): DocumentTreeItem {
  const { id, workspaceId, title, parentId, sortOrder, manualSortOrder, revision, status, updatedAt, previewText } =
    snapshot;
  return {
    id,
    workspaceId,
    title,
    parentId,
    sortOrder,
    manualSortOrder,
    revision,
    status,
    updatedAt,
    ...(previewText === undefined ? {} : { previewText }),
  };
}

export class DocumentService {
  constructor(
    private readonly documents: DocumentRepository,
    private readonly writer: DocumentWritePort,
  ) {}

  async create(actor: ActorContext, input: CreateDocumentInput): Promise<DocumentSnapshot> {
    const creation =
      input.operationId === undefined
        ? undefined
        : {
            actorId: actor.userId,
            operationId: input.operationId,
            requestHash: createHash('sha256')
              .update(
                JSON.stringify(
                  {
                    title: input.title,
                    content: input.content,
                    contentSchemaVersion: input.contentSchemaVersion ?? CURRENT_CONTENT_SCHEMA_VERSION,
                    parentId: input.parentId ?? null,
                  },
                  (_key, value: unknown) =>
                    value !== null && typeof value === 'object' && !Array.isArray(value)
                      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
                      : value,
                ),
              )
              .digest('hex'),
          };
    return this.writer.mutateTree(
      actor.workspaceId,
      documents => {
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
          treeWrites: prepareSiblingRepairs(documents, siblings, input.now),
          writes: [
            prepareWrite(document, null, {
              actorId: actor.userId,
              source: 'web',
              reason: 'initial',
              now: input.now,
            }),
          ],
        };
      },
      creation === undefined ? undefined : { creation },
    );
  }

  async get(actor: ActorContext, id: DocumentId): Promise<DocumentSnapshot> {
    return (await this.requireDocument(actor, id)).snapshot();
  }

  async listTree(actor: ActorContext): Promise<readonly DocumentTreeItem[]> {
    const documents = (await this.documents.listTree(actor.workspaceId)).map(toTreeItem);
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
    return (await this.documents.listTree(actor.workspaceId, true))
      .filter(item => item.status === 'trashed')
      .sort(
        (a, b) =>
          (b.trashedAt?.getTime() ?? 0) - (a.trashedAt?.getTime() ?? 0) ||
          (a.sortOrder < b.sortOrder ? -1 : a.sortOrder > b.sortOrder ? 1 : a.id < b.id ? -1 : 1),
      )
      .map(snapshot => {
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
          const tree = changeDocumentTree(
            snapshot,
            { status: 'trashed', trashedAt: input.now, trashBatchId: batchId },
            snapshot.revision,
            input.now,
          );
          return [{ tree, expectedRevision: snapshot.revision }];
        });
        const selected = writes.find(write => write.tree.id === id);
        if (selected === undefined) throw new DocumentNotFoundError(id);
        return { document: selected.tree, writes: [], treeWrites: writes };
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
          const tree = changeDocumentTree(
            snapshot,
            {
              status: 'active',
              trashedAt: null,
              trashBatchId: null,
              parentId: snapshot.id === id ? restoredRootParentId : snapshot.parentId,
              sortOrder: snapshot.id === id ? restoredRootSortOrder : snapshot.sortOrder,
              manualSortOrder: snapshot.id === id ? targetUsesManualOrder : snapshot.manualSortOrder,
            },
            snapshot.revision,
            input.now,
          );
          return [{ tree, expectedRevision: snapshot.revision }];
        });
        const selected = lifecycleWrites.find(write => write.tree.id === id);
        if (selected === undefined) throw new DocumentNotFoundError(id);
        return { document: selected.tree, writes: [], treeWrites: [...siblingRepairs, ...lifecycleWrites] };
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
      const tree = changeDocumentTree(
        current,
        {
          parentId: input.targetParentId,
          sortOrder: generateKeyBetween(previousKey, nextKey),
          manualSortOrder: true,
        },
        input.baseRevision,
        input.now,
      );
      return {
        document: tree,
        writes: [],
        treeWrites: [
          ...prepareSiblingRepairs(documents, targetSiblings, input.now),
          { tree, expectedRevision: input.baseRevision },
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

function collectDescendantIds(rootId: DocumentId, documents: readonly DocumentTreeSnapshot[]): Set<DocumentId> {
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
