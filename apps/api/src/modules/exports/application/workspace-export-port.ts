import type { ContentSchemaVersion, ConversionWarning, EditorDocument } from '@dontskb/editor';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';

export type ExportDocument = {
  id: DocumentId;
  title: string;
  parentId: DocumentId | null;
  sortOrder: string;
  status: 'active' | 'trashed';
  revision: number;
  content: EditorDocument;
  contentSchemaVersion: ContentSchemaVersion;
  tags: readonly string[];
};

export interface WorkspaceExportReader {
  readSnapshot(workspaceId: WorkspaceId): Promise<readonly ExportDocument[]>;
}

export type ExportWarning = ConversionWarning & { documentId: DocumentId };
export type WorkspaceExport = { filename: string; bytes: Uint8Array };
