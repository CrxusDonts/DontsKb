import type { InternalDocumentLink, SearchBlock } from '@dontskb/editor';

import type { Document } from '../domain/document';

export interface DocumentWritePort {
  persist(input: {
    document: Document;
    expectedRevision: number | null;
    links: readonly InternalDocumentLink[];
    searchBlocks: readonly SearchBlock[];
  }): Promise<void>;
}
