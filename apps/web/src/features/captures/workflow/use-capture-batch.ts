import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { registerDesktopDeparture } from '../../../platform/desktop-lifecycle';
import { useLogoutDeparture } from '../../auth/logout-button';
import type { Capture } from '../capture-api';
import { invalidateCaptureCounts } from '../capture-cache';
import {
  type BatchInput,
  type CaptureWorkflowApi,
  CaptureWorkflowConflict,
  CaptureWorkflowRejected,
  type MergePreview,
  type MergeReceipt,
} from './capture-workflow-api';

export function useCaptureBatch({
  api,
  selected,
  onComplete,
}: {
  api: CaptureWorkflowApi;
  selected: Capture[];
  onComplete: (kind: 'batch' | 'confirm' | 'refresh') => void;
}) {
  const cache = useQueryClient();
  const [mode, setMode] = useState<'overview' | 'merge' | 'append' | 'link'>('overview');
  const [title, setTitle] = useState('整理的资料');
  const [parentId, setParentId] = useState('');
  const [documentId, setDocumentId] = useState('');
  const [preview, setPreview] = useState<MergePreview | null>(null);
  const [result, setResult] = useState<MergeReceipt | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [command, setCommand] = useState<BatchInput | null>(null);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [confirmUnknown, setConfirmUnknown] = useState(false);
  const router = useRouter({ warn: false });
  const registerLogoutDeparture = useLogoutDeparture();
  const departure = useRef<() => Promise<boolean>>(async () => true);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const registerDeparture = useCallback((guard: () => Promise<boolean>) => {
    departure.current = guard;
    return () => {
      departure.current = async () => true;
    };
  }, []);
  const reviewDeparture = useRef<() => Promise<boolean>>(async () => true);
  const registerReviewDeparture = useCallback((guard: () => Promise<boolean>) => {
    reviewDeparture.current = guard;
    return () => {
      reviewDeparture.current = async () => true;
    };
  }, []);
  const frozen = busy || !!command || confirmUnknown;
  const frozenRef = useRef(frozen);
  frozenRef.current = frozen;
  const leave = useRef(async () => true);
  leave.current = async () => {
    if (frozenRef.current) {
      setError('请先确认当前操作结果，再离开。');
      return false;
    }
    return (await reviewDeparture.current()) && departure.current();
  };
  useEffect(
    () => registerLogoutDeparture(() => leave.current(), { isBusy: () => frozenRef.current }),
    [registerLogoutDeparture],
  );
  useEffect(() => registerDesktopDeparture(() => leave.current()), []);
  useEffect(
    () => router?.history.block({ enableBeforeUnload: false, blockerFn: async () => !(await leave.current()) }),
    [router],
  );
  useEffect(() => {
    const before = (event: BeforeUnloadEvent) => {
      if (frozenRef.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, []);
  const invalidate = async () => {
    invalidateCaptureCounts(cache);
    await cache.invalidateQueries({ queryKey: ['captures'] });
    await cache.invalidateQueries({ queryKey: ['document-tree'] });
  };
  const resetReview = () => {
    setPreview(null);
    if (!needsRefresh) setError(null);
    setResult(null);
    setStatus('');
    setMode('overview');
  };
  const guard = async () => !frozen && (await departure.current());
  const fail = (failure: unknown) => {
    if (failure instanceof CaptureWorkflowRejected) {
      setCommand(null);
      setConfirmUnknown(false);
    }
    if (!alive.current) return;
    setError(failure instanceof Error ? failure.message : '操作未完成，请重试。');
    if (failure instanceof CaptureWorkflowConflict) {
      setNeedsRefresh(true);
      setCommand(null);
      setPreview(null);
      setConfirmUnknown(false);
    }
  };
  const refresh = async () => {
    if (frozen) return;
    await invalidate();
    setNeedsRefresh(false);
    onComplete('refresh');
    setError(null);
    setCommand(null);
    setConfirmUnknown(false);
    resetReview();
  };
  const batch = async (action: BatchInput['action'], explicit?: Capture[]) => {
    const captures = explicit ?? selected;
    if (busy) return;
    if ((!command && !captures.length) || needsRefresh) return;
    const input = command ?? {
      clientOperationId: crypto.randomUUID(),
      items: captures.map(item => ({ id: item.id, baseRevision: item.revision })),
      action,
      ...(action === 'link' ? { documentId } : {}),
    };
    setCommand(input);
    setBusy(true);
    setError(null);
    try {
      const receipt = await api.batch(input);
      if (!alive.current) return;
      setCommand(null);
      onComplete('batch');
      setMode('overview');
      setStatus(
        `${receipt.items.length} 张卡片${action === 'archive' ? '已归档' : action === 'restore' ? '已恢复' : '已关联页面'}。`,
      );
      await invalidate();
    } catch (failure) {
      fail(failure);
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const prepare = async () => {
    if (frozen) return;
    if (!selected.length || (mode === 'append' ? !documentId : !title.trim()) || needsRefresh) return;
    setBusy(true);
    setError(null);
    try {
      const next =
        mode === 'append' && api.appendPreview
          ? await api.appendPreview({
              clientOperationId: crypto.randomUUID(),
              items: selected.map(item => ({ id: item.id, baseRevision: item.revision })),
              targetDocumentId: documentId,
            })
          : await api.preview({
              clientOperationId: crypto.randomUUID(),
              items: selected.map(item => ({ id: item.id, baseRevision: item.revision })),
              title: title.trim(),
              parentId: parentId || null,
            });
      if (!alive.current) return;
      setPreview(next);
    } catch (failure) {
      fail(failure);
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const confirm = async () => {
    if (!preview || busy || needsRefresh) return;
    setBusy(true);
    setError(null);
    setConfirmUnknown(true);
    try {
      const receipt = await api.confirm(preview);
      if (!alive.current) return;
      setResult(receipt);
      setPreview(null);
      onComplete('confirm');
      setConfirmUnknown(false);
      await invalidate();
    } catch (failure) {
      fail(failure);
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  return {
    mode,
    setMode,
    title,
    setTitle,
    parentId,
    setParentId,
    documentId,
    setDocumentId,
    preview,
    setPreview,
    result,
    busy,
    error,
    setError,
    status,
    command,
    needsRefresh,
    setNeedsRefresh,
    confirmUnknown,
    frozen,
    batch,
    prepare,
    confirm,
    refresh,
    fail,
    resetReview,
    guard,
    registerDeparture,
    registerReviewDeparture,
  };
}
export type CaptureBatch = ReturnType<typeof useCaptureBatch>;
