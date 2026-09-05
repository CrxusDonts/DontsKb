import type { DocumentId, WorkspaceId } from '@dontskb/shared';

export type Tag = {
  id: string;
  workspaceId: WorkspaceId;
  name: string;
  normalizedName: string;
};

export type NormalizedTagName = Pick<Tag, 'name' | 'normalizedName'>;

export interface TagRepository {
  listWorkspaceTags(
    workspaceId: WorkspaceId,
    normalizedPrefix: string,
  ): Promise<readonly Tag[]>;
  listDocumentTags(
    workspaceId: WorkspaceId,
    documentId: DocumentId,
  ): Promise<readonly Tag[] | null>;
  replaceDocumentTags(input: {
    workspaceId: WorkspaceId;
    documentId: DocumentId;
    tags: readonly NormalizedTagName[];
  }): Promise<readonly Tag[] | null>;
}
