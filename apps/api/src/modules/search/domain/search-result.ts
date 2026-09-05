import type { DocumentId } from '@dontskb/shared';

export interface SearchResult {
  documentId: DocumentId;
  title: string;
  snippet: string;
  sourceBlockId: string | null;
  matchedBy: 'title' | 'tag' | 'body';
  score: number;
  updatedAt: Date;
}

export interface SearchPage {
  items: readonly SearchResult[];
  nextCursor: string | null;
}
