import type { DocumentId } from '@dontskb/shared';
import type { CaptureKind } from '../../captures/domain/capture';

export type SearchScope = 'documents' | 'captures' | 'all';
export interface DocumentSearchResult {
  type: 'document';
  documentId: DocumentId;
  title: string;
  snippet: string;
  sourceBlockId: string | null;
  matchedBy: 'title' | 'tag' | 'body';
  score: number;
  updatedAt: Date;
}
export interface CaptureSearchResult {
  type: 'capture';
  captureId: string;
  kind: CaptureKind;
  title: string;
  snippet: string;
  sourceUrl: string | null;
  matchedBy: 'title' | 'note' | 'raw';
  score: number;
  updatedAt: Date;
}
export type SearchResult = DocumentSearchResult | CaptureSearchResult;
export interface SearchPage<T extends SearchResult = SearchResult> {
  items: readonly T[];
  nextCursor: string | null;
}
