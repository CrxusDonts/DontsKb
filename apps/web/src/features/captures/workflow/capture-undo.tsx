import { Button } from '@dontskb/ui/kit/button';
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { queryKeys } from '../../../app/query-keys';
import { ToastNotice } from '../../../ui/toast-notice';
import { type CaptureApi, type CaptureCard, toCaptureCard, useCaptureApi } from '../capture-api';
import {
  type CapturePosition,
  removeCaptureFromLists,
  restoreCapturePositions,
  updateCaptureCaches,
} from '../capture-cache';

export const captureUndoKey = queryKeys.captures.undo;

export type CaptureUndoAction = 'trash' | 'archive' | 'unarchive';

export interface CaptureUndo {
  action: CaptureUndoAction;
  capture: CaptureCard;
  positions: CapturePosition[];
  expiresAt: number;
}

export function snapshotCapturePositions(client: QueryClient, id: string): CapturePosition[] {
  const positions: CapturePosition[] = [];
  for (const [key, data] of client.getQueriesData<unknown>({ queryKey: queryKeys.captures.listRoot })) {
    if (!data || typeof data !== 'object' || !Array.isArray((data as { pages?: unknown }).pages)) continue;
    const pages = (data as { pages: { items?: CaptureCard[] }[] }).pages;
    pages.forEach((page, pageIndex) =>
      page.items?.forEach((capture, index) => {
        if (capture.id === id) {
          positions.push({
            key,
            page: pageIndex,
            index,
            capture,
            ...(page.items![index - 1] ? { beforeId: page.items![index - 1]!.id } : {}),
            ...(page.items![index + 1] ? { afterId: page.items![index + 1]!.id } : {}),
          });
        }
      }),
    );
  }
  return positions;
}

function undoCopy(action: CaptureUndoAction) {
  switch (action) {
    case 'archive':
      return { message: '已归档', button: '撤销归档' };
    case 'unarchive':
      return { message: '已取消归档', button: '撤销' };
    case 'trash':
      return { message: '已移入回收站', button: '撤销移入回收站' };
  }
}

export function CaptureUndoNotice({
  api: override,
  onRestored,
}: {
  api?: CaptureApi | undefined;
  onRestored?: (capture: CaptureCard) => void;
}) {
  const api = useCaptureApi(override);
  const client = useQueryClient();
  const { data: undo } = useQuery<CaptureUndo | null>({
    queryKey: captureUndoKey,
    queryFn: () => null,
    initialData: null,
    enabled: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(
      () => {
        if (client.getQueryData(captureUndoKey) === undo) client.setQueryData(captureUndoKey, null);
      },
      Math.max(0, undo.expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [undo, client]);

  async function revert() {
    if (!undo || busy || Date.now() >= undo.expiresAt) return;
    setBusy(true);
    setError(null);
    try {
      const detail =
        undo.action === 'trash'
          ? await api.restore(undo.capture.id)
          : await api.patch(undo.capture.id, {
              archived: undo.action === 'unarchive',
              baseRevision: undo.capture.revision,
            });
      const card = toCaptureCard(detail);
      await client.cancelQueries({ queryKey: queryKeys.captures.listRoot });
      removeCaptureFromLists(client, card.id);
      restoreCapturePositions(client, undo.positions, card);
      updateCaptureCaches(client, detail);
      if (client.getQueryData(captureUndoKey) === undo) client.setQueryData(captureUndoKey, null);
      void client.invalidateQueries({ queryKey: queryKeys.captures.stats });
      void client.invalidateQueries({ queryKey: queryKeys.captures.tags });
      onRestored?.(card);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '撤销失败，可在对应列表中手动恢复。');
    } finally {
      setBusy(false);
    }
  }

  if (!undo && !error) return null;
  const copy = undo ? undoCopy(undo.action) : null;

  return (
    <ToastNotice
      tone={error ? 'error' : 'info'}
      action={
        undo && copy ? (
          <Button
            variant="ghost"
            type="button"
            busy={busy}
            aria-label={busy ? '正在恢复…' : undefined}
            onClick={() => void revert()}
          >
            <Undo2 size={15} aria-hidden />
            {copy.button}
          </Button>
        ) : undefined
      }
    >
      <span data-capture-undo>{error ?? copy?.message}</span>
    </ToastNotice>
  );
}
