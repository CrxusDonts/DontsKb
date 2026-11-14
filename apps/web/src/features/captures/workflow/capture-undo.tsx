import { Button } from '@dontskb/ui/kit/button';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Undo2 as ArrowCounterClockwiseIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ToastNotice } from '../../../ui/toast-notice';
import { type Capture, type CaptureDetailApi, useCaptureDetailApi } from '../capture-api';
import {
  type CapturePosition,
  removeCaptureFromLists,
  restoreCapturePositions,
  updateCaptureCaches,
} from '../capture-cache';

export const captureUndoKey = ['captures', 'undo'] as const;
export interface CaptureUndo {
  capture: Capture;
  positions: CapturePosition[];
  expiresAt: number;
}
// Stored in the session query cache so returning to the list preserves the undo window.
export function CaptureUndoNotice({
  api: override,
  onRestored,
  onBusyChange,
}: {
  api?: CaptureDetailApi;
  onRestored?: (capture: Capture) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const api = useCaptureDetailApi(override);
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
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);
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
  async function restore() {
    if (!undo || busy || Date.now() >= undo.expiresAt) return;
    setBusy(true);
    setError(null);
    try {
      const receipt = await api.restore(undo.capture.id, undo.capture.revision);
      let next: Capture = {
        ...undo.capture,
        revision: receipt.revision,
        previewStatus: receipt.previewStatus,
        trashedAt: null,
      };
      try {
        const fresh = await api.get(next.id);
        if (fresh.revision >= next.revision) next = fresh;
      } catch {
        /* A confirmed restore stays successful. */
      }
      // Fence requests issued before or during restore before publishing restored membership.
      await client.cancelQueries({ queryKey: ['captures', 'list'] });
      removeCaptureFromLists(client, next.id);
      if (!next.trashedAt) restoreCapturePositions(client, undo.positions, next);
      updateCaptureCaches(client, next);
      if (client.getQueryData(captureUndoKey) === undo) client.setQueryData(captureUndoKey, null);
      void client.invalidateQueries({ queryKey: ['captures', 'list'], refetchType: 'none' });
      onRestored?.(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '恢复失败，可在回收站重试。');
    } finally {
      setBusy(false);
    }
  }
  return undo || error ? (
    <ToastNotice
      tone={error ? 'error' : 'info'}
      action={
        undo ? (
          <Button variant="ghost" type="button" disabled={busy} onClick={() => void restore()}>
            <ArrowCounterClockwiseIcon size={16} aria-hidden="true" />
            {busy ? '正在恢复…' : '撤销移入回收站'}
          </Button>
        ) : undefined
      }
    >
      <span data-capture-undo>{error ?? '已移入回收站'}</span>
    </ToastNotice>
  ) : null;
}
