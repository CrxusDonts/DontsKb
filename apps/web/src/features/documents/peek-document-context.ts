import { createContext } from 'react';

export interface PeekDocumentController {
  openPeek: (documentId: string, blockId?: string) => void;
}

export const PeekDocumentContext = createContext<PeekDocumentController | null>(null);
