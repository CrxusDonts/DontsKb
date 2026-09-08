import type { DocumentId, WorkspaceId } from '@dontskb/shared';

import type { SearchResult } from '../domain/search-result';

export interface SearchCursor {
  scope?: string;
  score: number;
  updatedAt: Date;
  documentId: DocumentId;
}

export interface SearchRequest {
  tag?: string;
  rootDocumentId?: string;
  updatedAfter?: Date;
  workspaceId: WorkspaceId;
  query: string;
  limit: number;
  cursor: SearchCursor | null;
}

export interface SearchPortPage {
  items: readonly SearchResult[];
  nextCursor: SearchCursor | null;
}

export interface SearchPort {
  search(input: SearchRequest): Promise<SearchPortPage>;
}
