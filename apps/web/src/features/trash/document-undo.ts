import type { QueryClient } from '@tanstack/react-query';

export const documentUndoQueryKey = ['document-trash', 'undo'] as const;
export interface DocumentUndo {
  token: string;
  documentId: string;
  workspaceId: string;
  title: string;
  revision: number;
  expiresAt: number;
  restoring?: boolean;
  error?: string | undefined;
  // The restore endpoint owns batch membership and placement. Cached tree IDs
  // cannot describe its actual transaction, so never recreate those pages here.
  restoreScope: 'same-trash-batch-subtree';
}
export function publishDocumentUndo(
  client: QueryClient,
  receipt: Pick<DocumentUndo, 'documentId' | 'workspaceId' | 'title' | 'revision'>,
): void {
  client.setQueryDefaults(documentUndoQueryKey, { gcTime: Infinity });
  client.setQueryData<DocumentUndo>(documentUndoQueryKey, {
    ...receipt,
    token: crypto.randomUUID(),
    expiresAt: Date.now() + 7000,
    restoreScope: 'same-trash-batch-subtree',
  });
}
