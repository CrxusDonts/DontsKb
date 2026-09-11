import { normalizeDocumentTitle } from './document-title';
import { CURRENT_CONTENT_SCHEMA_VERSION, type ContentSchemaVersion, type EditorDocument } from '@dontskb/editor';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';

export class RevisionConflictError extends Error {
  constructor(
    readonly expectedRevision: number,
    readonly actualRevision: number,
  ) {
    super(`Expected revision ${expectedRevision}, but document is at revision ${actualRevision}.`);
    this.name = 'RevisionConflictError';
  }
}

export type DocumentSnapshot = {
  id: DocumentId;
  workspaceId: WorkspaceId;
  title: string;
  parentId: DocumentId | null;
  sortOrder: string;
  manualSortOrder: boolean;
  content: EditorDocument;
  contentSchemaVersion: ContentSchemaVersion;
  revision: number;
  status: 'active' | 'trashed';
  trashedAt: Date | null;
  trashBatchId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

type CreateDocumentProps = {
  id: DocumentId;
  workspaceId: WorkspaceId;
  title: string;
  content: EditorDocument;
  now: Date;
  parentId?: DocumentId | null;
  sortOrder?: string;
  manualSortOrder?: boolean;
};

type RenameDocumentProps = {
  title: string;
  baseRevision: number;
  now: Date;
};

type ReplaceDocumentContentProps = {
  content: EditorDocument;
  contentSchemaVersion?: ContentSchemaVersion;
  baseRevision: number;
  now: Date;
};

type UpdateDocumentProps = {
  title?: string;
  content?: EditorDocument;
  contentSchemaVersion?: ContentSchemaVersion;
  baseRevision: number;
  now: Date;
};

type MoveDocumentProps = {
  parentId: DocumentId | null;
  sortOrder: string;
  manualSortOrder?: boolean;
  baseRevision: number;
  now: Date;
};

type TrashDocumentProps = {
  batchId: string;
  baseRevision: number;
  now: Date;
};

type RestoreFromTrashProps = {
  parentId: DocumentId | null;
  sortOrder: string;
  manualSortOrder?: boolean;
  baseRevision: number;
  now: Date;
};

type RestoreDocumentProps = {
  title: string;
  content: EditorDocument;
  contentSchemaVersion?: ContentSchemaVersion;
  baseRevision: number;
  now: Date;
};

function cloneContent(content: EditorDocument): EditorDocument {
  return structuredClone(content);
}

function cloneSnapshot(snapshot: DocumentSnapshot): DocumentSnapshot {
  return {
    ...snapshot,
    content: cloneContent(snapshot.content),
    trashedAt: snapshot.trashedAt === null ? null : new Date(snapshot.trashedAt),
    createdAt: new Date(snapshot.createdAt),
    updatedAt: new Date(snapshot.updatedAt),
  };
}

export class Document {
  private constructor(private state: DocumentSnapshot) {}

  static create({
    id,
    workspaceId,
    title,
    content,
    now,
    parentId = null,
    sortOrder = 'a0',
    manualSortOrder = false,
  }: CreateDocumentProps): Document {
    return new Document({
      id,
      workspaceId,
      title: normalizeDocumentTitle(title),
      parentId,
      sortOrder,
      manualSortOrder,
      content: cloneContent(content),
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
      revision: 1,
      status: 'active',
      trashedAt: null,
      trashBatchId: null,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    });
  }

  static hydrate(snapshot: DocumentSnapshot): Document {
    return new Document(cloneSnapshot(snapshot));
  }

  rename({ title, baseRevision, now }: RenameDocumentProps): void {
    this.update({ title, baseRevision, now });
  }

  replaceContent({ content, contentSchemaVersion, baseRevision, now }: ReplaceDocumentContentProps): void {
    this.update({
      content,
      ...(contentSchemaVersion === undefined ? {} : { contentSchemaVersion }),
      baseRevision,
      now,
    });
  }

  update({ title, content, contentSchemaVersion, baseRevision, now }: UpdateDocumentProps): void {
    this.assertExpectedRevision(baseRevision);
    if (title === undefined && content === undefined) {
      throw new Error('Document update requires title or content.');
    }
    if (title !== undefined) {
      this.state.title = normalizeDocumentTitle(title);
    }
    if (content !== undefined) {
      this.state.content = cloneContent(content);
      this.state.contentSchemaVersion = contentSchemaVersion ?? CURRENT_CONTENT_SCHEMA_VERSION;
    }
    this.advanceRevision(now);
  }

  move({
    parentId,
    sortOrder,
    manualSortOrder = this.state.manualSortOrder,
    baseRevision,
    now,
  }: MoveDocumentProps): void {
    this.assertExpectedRevision(baseRevision);
    this.state.parentId = parentId;
    this.state.sortOrder = sortOrder;
    this.state.manualSortOrder = manualSortOrder;
    this.advanceRevision(now);
  }

  moveToTrash({ batchId, baseRevision, now }: TrashDocumentProps): void {
    this.assertExpectedRevision(baseRevision);
    this.state.status = 'trashed';
    this.state.trashedAt = new Date(now);
    this.state.trashBatchId = batchId;
    this.advanceRevision(now);
  }

  restoreFromTrash({
    parentId,
    sortOrder,
    manualSortOrder = this.state.manualSortOrder,
    baseRevision,
    now,
  }: RestoreFromTrashProps): void {
    this.assertExpectedRevision(baseRevision);
    this.state.status = 'active';
    this.state.trashedAt = null;
    this.state.trashBatchId = null;
    this.state.parentId = parentId;
    this.state.sortOrder = sortOrder;
    this.state.manualSortOrder = manualSortOrder;
    this.advanceRevision(now);
  }

  restore({ title, content, contentSchemaVersion, baseRevision, now }: RestoreDocumentProps): void {
    this.assertExpectedRevision(baseRevision);
    this.state.title = normalizeDocumentTitle(title);
    this.state.content = cloneContent(content);
    this.state.contentSchemaVersion = contentSchemaVersion ?? CURRENT_CONTENT_SCHEMA_VERSION;
    this.advanceRevision(now);
  }

  snapshot(): DocumentSnapshot {
    return cloneSnapshot(this.state);
  }

  private assertExpectedRevision(baseRevision: number): void {
    if (this.state.revision !== baseRevision) {
      throw new RevisionConflictError(baseRevision, this.state.revision);
    }
  }

  private advanceRevision(now: Date): void {
    this.state.revision += 1;
    this.state.updatedAt = new Date(now);
  }
}
