import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { Button } from '@dontskb/ui/kit/button';
import { ToastNotice } from '../../ui/toast-notice';
import { type DocumentUndo, documentUndoQueryKey } from './document-undo';
import { createTrashApi, type TrashApi } from './trash-api';

export function DocumentUndoNotice({
  api: providedApi,
  onOpenDocument,
}: {
  api?: TrashApi | undefined;
  onOpenDocument?: ((documentId: string) => void) | undefined;
}) {
  const client = useQueryClient();
  const apiClient = useBackendClient();
  const api = useMemo(() => providedApi ?? createTrashApi(apiClient), [apiClient, providedApi]);
  const { data: undo } = useQuery<DocumentUndo | null>({
    queryKey: documentUndoQueryKey,
    queryFn: () => null,
    enabled: false,
    gcTime: Infinity,
  });
  const busy = undo?.restoring === true;
  const error = undo?.error ?? null;
  const dismiss = (token: string) => {
    client.setQueryData<DocumentUndo | null>(documentUndoQueryKey, current =>
      current?.token === token ? null : current,
    );
  };
  useEffect(() => {
    if (!undo || busy || error) return;
    const timer = window.setTimeout(() => dismiss(undo.token), Math.max(0, undo.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [undo, busy, error, client]);
  if (!undo) return null;
  const restore = async () => {
    const receipt = client.getQueryData<DocumentUndo | null>(documentUndoQueryKey);
    if (!receipt || receipt.restoring || receipt.token !== undo.token) return;
    client.setQueryData<DocumentUndo>(documentUndoQueryKey, { ...receipt, error: undefined, restoring: true });
    try {
      await api.restore(receipt.documentId, receipt.revision);
    } catch (caught) {
      client.setQueryData<DocumentUndo | null>(documentUndoQueryKey, current =>
        current?.token === receipt.token
          ? {
              ...current,
              restoring: false,
              error: caught instanceof Error ? caught.message : '无法撤销，请重试或从回收站恢复。',
            }
          : current,
      );
      return;
    }
    // The server has confirmed restore. A subsequent refresh failure must not
    // offer the same obsolete revision as another lifecycle mutation.
    dismiss(receipt.token);
    await Promise.allSettled(
      [
        queryKeys.documents.tree,
        queryKeys.documents.trash,
        queryKeys.documents.root,
        queryKeys.navigation.root,
        queryKeys.search.root,
        queryKeys.workspaceTags.root,
        queryKeys.documents.tagsRoot,
        queryKeys.documents.backlinksRoot,
      ].map(queryKey => client.invalidateQueries({ queryKey })),
    );
    onOpenDocument?.(receipt.documentId);
  };
  return (
    <ToastNotice
      tone={error === null ? 'info' : 'error'}
      {...(busy ? {} : { onDismiss: () => dismiss(undo.token) })}
      action={
        <Button type="button" disabled={busy} onClick={() => void restore()}>
          {busy ? '正在恢复…' : error ? '重试撤销' : '撤销'}
        </Button>
      }
    >
      {error ?? `“${undo.title}”已移入回收站`}
      <span className="block text-muted">撤销会将此页面恢复到工作区顶层；之后也可从回收站恢复。</span>
    </ToastNotice>
  );
}
