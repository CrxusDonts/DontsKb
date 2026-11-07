import type { QueryClient } from '@tanstack/react-query';

export const documentUndoQueryKey = ['document-trash', 'undo'] as const;
export interface DocumentUndo {
  token: string;
  documentId: string;
  workspaceId?: string;
  accountId?: string | undefined;
  title: string;
  revision: number;
  expiresAt: number;
  restoring?: boolean;
  error?: string | undefined;
  // Restore returns one document at the root. Never recreate child pages from cached navigation IDs.
  restoreScope: 'single-document';
}
export function publishDocumentUndo(
  client: QueryClient,
  receipt: Pick<DocumentUndo, 'documentId' | 'workspaceId' | 'accountId' | 'title' | 'revision'>,
): void {
  client.setQueryDefaults(documentUndoQueryKey, { gcTime: Infinity });
  client.setQueryData<DocumentUndo>(documentUndoQueryKey, {
    ...receipt,
    token: crypto.randomUUID(),
    expiresAt: Date.now() + 7000,
    restoreScope: 'single-document',
  });
}
