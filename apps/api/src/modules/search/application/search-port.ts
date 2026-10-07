import type { WorkspaceId } from '@dontskb/shared';

import type { SearchResult, SearchScope } from '../domain/search-result';

export interface SearchCursor {
  scope?: string;
  score: number;
  updatedAt: Date;
  resultType: SearchResult['type'];
  resultId: string;
}

export interface SearchRequest {
  scope: SearchScope;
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

export class CaptureSourceHostnameUpgradeRequiredError extends Error {
  constructor() {
    super('Capture source hostname upgrade is not verified; run db:migrate.');
  }
}
