import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { queryKeys } from '../../app/query-keys';
import { Button } from '@dontskb/ui/kit/button';
import { ToastNotice } from '../../ui/toast-notice';
import { dismissFavoriteUndo, type FavoriteUndo, favoriteUndoQueryKey } from './favorite-undo';

export function FavoriteUndoNotice() {
  const client = useQueryClient();
  const { data: undo } = useQuery<FavoriteUndo | null>({
    queryKey: favoriteUndoQueryKey,
    queryFn: () => null,
    enabled: false,
    gcTime: Infinity,
  });
  useEffect(() => {
    if (!undo || undo.restoring || undo.error) return;
    const timer = window.setTimeout(
      () => dismissFavoriteUndo(client, undo.token),
      Math.max(0, undo.expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [client, undo]);
  if (!undo || !undo.isCurrent()) return null;
  const restore = async () => {
    const receipt = client.getQueryData<FavoriteUndo | null>(favoriteUndoQueryKey);
    if (!receipt || receipt.token !== undo.token || receipt.restoring || !receipt.isCurrent()) return;
    if (!receipt.error && receipt.expiresAt <= Date.now()) {
      dismissFavoriteUndo(client, receipt.token);
      return;
    }
    client.setQueryData<FavoriteUndo>(favoriteUndoQueryKey, { ...receipt, restoring: true, error: undefined });
    try {
      await receipt.restore();
    } catch {
      if (receipt.isCurrent())
        client.setQueryData<FavoriteUndo | null>(favoriteUndoQueryKey, current =>
          current?.token === receipt.token
            ? { ...current, restoring: false, error: '无法恢复收藏，请重试。' }
            : current,
        );
      return;
    }
    if (!receipt.isCurrent()) return;
    dismissFavoriteUndo(client, receipt.token);
    void client.invalidateQueries({ queryKey: queryKeys.navigation.root }).catch(() => undefined);
  };
  return (
    <ToastNotice
      tone={undo.error ? 'error' : 'info'}
      {...(undo.restoring ? {} : { onDismiss: () => dismissFavoriteUndo(client, undo.token) })}
      action={
        <Button
          type="button"
          busy={!!undo.restoring}
          aria-label={undo.restoring ? '正在恢复…' : undefined}
          onClick={() => void restore()}
        >
          {undo.error ? '重试撤销' : '撤销'}
        </Button>
      }
    >
      {undo.error ?? '已取消收藏'}
    </ToastNotice>
  );
}
