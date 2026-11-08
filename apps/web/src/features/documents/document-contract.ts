import type { BackendComponents } from '@dontskb/api-client';
import {
  type ContentSchemaVersion,
  CURRENT_CONTENT_SCHEMA_VERSION,
  type EditorDocument,
  parseEditorDocument,
} from '@dontskb/editor';

export interface DocumentSnapshot {
  id: string;
  ownerId?: string;
  /** Only injected legacy fixtures may carry a workspace; the Java adapter never manufactures one. */
  workspaceId?: string;
  title: string;
  content: EditorDocument;
  /** Local editor format, distinct from the Java envelope schema version 4. */
  contentSchemaVersion: ContentSchemaVersion;
  revision: number;
  updatedAt: string;
}
export function nativeContent(content: EditorDocument): BackendComponents['schemas']['DocumentContent'] {
  // Validate the actual Tiptap format before narrowing its generic TS node shape to the generated contract.
  const editor = parseEditorDocument(content);
  return { schemaVersion: 4, editor: editor as unknown as BackendComponents['schemas']['EditorDocument'] };
}
export function toDocumentSnapshot(document: BackendComponents['schemas']['Document']): DocumentSnapshot {
  if (document.content.schemaVersion !== 4)
    throw new Error('该正文版本尚未接入当前编辑器，请保留原文并使用受支持的文档。');
  return {
    id: document.id,
    ownerId: document.ownerId,
    title: document.title,
    content: parseEditorDocument(document.content.editor),
    contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    revision: document.revision,
    updatedAt: document.updatedAt,
  };
}
