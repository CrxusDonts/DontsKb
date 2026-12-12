import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { queryKeys } from '../../../app/query-keys';
import { type CaptureApi, type CaptureDetail } from '../capture-api';
import { invalidateCaptureCounts, removeCaptureFromLists, updateCaptureCaches } from '../capture-cache';
import { normalizeTagInput } from '../composing/capture-tags';

export type TitleSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

/** 串行化单卡详情变更队列，防止并发编辑撞 409 或慢响应覆写缓存。 */
export function useCaptureDetailMutations({
  api,
  captureId,
  detail,
  onClose,
  onSelectId,
  onPromotedDocument,
  onTrashed,
  onPollsReset,
}: {
  api: CaptureApi;
  captureId: string | null;
  detail: CaptureDetail | undefined;
  onClose: () => void;
  onSelectId?: ((id: string) => void) | undefined;
  onPromotedDocument?: ((documentId: string) => void) | undefined;
  onTrashed?: ((capture: CaptureDetail) => void | Promise<void>) | undefined;
  onPollsReset?: (() => void) | undefined;
}) {
  const client = useQueryClient();
  const [titleDraft, setTitleDraft] = useState('');
  const [titleStatus, setTitleStatus] = useState<TitleSaveStatus>('idle');
  const [newTagInput, setNewTagInput] = useState('');
  const [tagBusy, setTagBusy] = useState(false);
  const [entryInput, setEntryInput] = useState('');
  const [entryBusy, setEntryBusy] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editingEntryText, setEditingEntryText] = useState('');
  const [promotingId, setPromotingId] = useState<string>();
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmPermanentDelete, setConfirmPermanentDelete] = useState(false);

  const detailRef = useRef(detail);
  detailRef.current = detail;
  const titleDraftRef = useRef(titleDraft);
  titleDraftRef.current = titleDraft;
  const titleStatusRef = useRef(titleStatus);
  titleStatusRef.current = titleStatus;

  const departureVersion = useRef(0);
  useLayoutEffect(
    () => () => {
      departureVersion.current += 1;
    },
    [captureId],
  );

  const queuesRef = useRef(new Map<string, Promise<unknown>>());
  const pendingCountRef = useRef(new Map<string, number>());
  const promoteOpIdsRef = useRef(new Map<string, string>());

  const hasPendingMutation = useCallback((id: string) => (pendingCountRef.current.get(id) ?? 0) > 0, []);

  const latestDetailFor = useCallback(
    (targetId: string): CaptureDetail | undefined => {
      const cached = client.getQueryData<CaptureDetail>(queryKeys.captures.detail(targetId));
      if (cached && cached.id === targetId) return cached;
      if (detailRef.current && detailRef.current.id === targetId) return detailRef.current;
      return undefined;
    },
    [client],
  );

  function applyUpdatedDetail(next: CaptureDetail) {
    updateCaptureCaches(client, next);
    setActionError(null);
  }

  function enqueue<T>(targetId: string, run: (latest: CaptureDetail) => Promise<T>): Promise<T | undefined> {
    pendingCountRef.current.set(targetId, (pendingCountRef.current.get(targetId) ?? 0) + 1);
    const prev = queuesRef.current.get(targetId) ?? Promise.resolve();
    const task = prev
      .catch(() => undefined)
      .then(async () => {
        const latest = latestDetailFor(targetId);
        if (!latest) return undefined;
        return run(latest);
      });
    const tracked = task.finally(() => {
      const left = (pendingCountRef.current.get(targetId) ?? 1) - 1;
      if (left <= 0) pendingCountRef.current.delete(targetId);
      else pendingCountRef.current.set(targetId, left);
      if (queuesRef.current.get(targetId) === tracked) queuesRef.current.delete(targetId);
    });
    queuesRef.current.set(targetId, tracked);
    return tracked;
  }

  function resetDraftState() {
    setNewTagInput('');
    setEntryInput('');
    setEditingEntryId(null);
    setEditingEntryText('');
    setActionError(null);
    setTitleStatus('idle');
    setConfirmPermanentDelete(false);
  }

  function isTitleDirty(): boolean {
    if (!captureId) return false;
    const current = latestDetailFor(captureId);
    if (!current || current.trashedAt !== null) return false;
    return titleDraftRef.current.trim() !== (current.title ?? '').trim();
  }

  async function saveTitleIfDirty(): Promise<boolean> {
    if (!captureId) return true;
    const current = latestDetailFor(captureId);
    if (!current || current.trashedAt !== null) return true;
    const trimmed = titleDraftRef.current.trim();
    if (trimmed === (current.title ?? '').trim()) return true;

    setTitleStatus('saving');
    setActionError(null);
    let savedOk = true;
    await enqueue(captureId, async latest => {
      if (latest.trashedAt !== null) return;
      const latestTitle = (latest.title ?? '').trim();
      if (trimmed === latestTitle) {
        if (detailRef.current?.id === latest.id) setTitleStatus('idle');
        return;
      }
      try {
        const updated = await api.patch(latest.id, {
          ...(trimmed ? { title: trimmed } : { clearTitle: true }),
          baseRevision: latest.revision,
        });
        updateCaptureCaches(client, updated);
        if (detailRef.current?.id === updated.id && titleDraftRef.current.trim() === trimmed) {
          setActionError(null);
          setTitleDraft(updated.title ?? '');
          setTitleStatus('saved');
        }
      } catch (error) {
        savedOk = false;
        if (detailRef.current?.id === latest.id) {
          setTitleStatus('error');
          setActionError(error instanceof Error ? error.message : '标题保存失败，请重试。');
        }
      }
    });
    return savedOk;
  }

  function afterTitleSave(leave: () => void) {
    const version = ++departureVersion.current;
    if (!isTitleDirty() || titleStatusRef.current === 'error') {
      leave();
      return;
    }
    void saveTitleIfDirty().then(ok => {
      if (ok && departureVersion.current === version) leave();
    });
  }

  function requestClose() {
    afterTitleSave(onClose);
  }

  function requestSelectId(nextId: string) {
    if (onSelectId) afterTitleSave(() => onSelectId(nextId));
  }

  async function togglePin() {
    if (!detail || detail.trashedAt !== null || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await enqueue(detail.id, async latest => {
        if (latest.trashedAt !== null) return;
        const updated = await api.patch(latest.id, {
          pinned: !latest.pinned,
          baseRevision: latest.revision,
        });
        applyUpdatedDetail(updated);
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '星标操作失败，请重试。');
    } finally {
      setActionBusy(false);
    }
  }

  async function toggleArchive() {
    if (!detail || detail.trashedAt !== null || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await enqueue(detail.id, async latest => {
        if (latest.trashedAt !== null) return;
        const updated = await api.patch(latest.id, {
          archived: !latest.archived,
          baseRevision: latest.revision,
        });
        applyUpdatedDetail(updated);
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '归档操作失败，请重试。');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleAddTag(raw: string) {
    if (!detail || tagBusy || detail.trashedAt !== null) return;
    const name = normalizeTagInput(raw);
    if (!name) return;
    if (detail.tags.some(t => t.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      setNewTagInput('');
      return;
    }
    setTagBusy(true);
    setActionError(null);
    try {
      await enqueue(detail.id, async latest => {
        if (latest.trashedAt !== null) return;
        if (latest.tags.some(t => t.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
          setNewTagInput('');
          return;
        }
        const updated = await api.addTag(latest.id, name);
        applyUpdatedDetail(updated);
        setNewTagInput('');
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '添加标签失败，请重试。');
    } finally {
      setTagBusy(false);
    }
  }

  async function handleRemoveTag(name: string) {
    if (!detail || tagBusy || detail.trashedAt !== null) return;
    setTagBusy(true);
    setActionError(null);
    try {
      await enqueue(detail.id, async latest => {
        if (latest.trashedAt !== null) return;
        const updated = await api.removeTag(latest.id, name);
        applyUpdatedDetail(updated);
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '移除标签失败，请重试。');
    } finally {
      setTagBusy(false);
    }
  }

  async function handleAddEntry() {
    if (!detail || entryBusy || detail.trashedAt !== null) return;
    const body = entryInput.trim();
    if (!body) return;
    setEntryBusy(true);
    setActionError(null);
    try {
      await enqueue(detail.id, async latest => {
        if (latest.trashedAt !== null) return;
        const updated = await api.addEntry(latest.id, body);
        applyUpdatedDetail(updated);
        setEntryInput('');
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '添加追记失败，请重试。');
    } finally {
      setEntryBusy(false);
    }
  }

  async function handleSaveEntryEdit(entryId: string) {
    if (!detail || entryBusy || detail.trashedAt !== null) return;
    const body = editingEntryText.trim();
    if (!body) return;
    setEntryBusy(true);
    setActionError(null);
    try {
      await enqueue(detail.id, async latest => {
        if (latest.trashedAt !== null) return;
        const updated = await api.updateEntry(latest.id, entryId, body);
        applyUpdatedDetail(updated);
        setEditingEntryId(null);
        setEditingEntryText('');
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '更新追记失败，请重试。');
    } finally {
      setEntryBusy(false);
    }
  }

  async function handleDeleteEntry(entryId: string) {
    if (!detail || entryBusy || detail.trashedAt !== null) return;
    setEntryBusy(true);
    setActionError(null);
    try {
      await enqueue(detail.id, async latest => {
        if (latest.trashedAt !== null) return;
        const updated = await api.deleteEntry(latest.id, entryId);
        applyUpdatedDetail(updated);
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '删除追记失败，请重试。');
    } finally {
      setEntryBusy(false);
    }
  }

  async function handleRefreshSnapshot() {
    if (!detail || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await enqueue(detail.id, async latest => {
        const updated = await api.refreshSnapshot(latest.id);
        onPollsReset?.();
        applyUpdatedDetail(updated);
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '重新抓取快照失败，请重试。');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleReEnrich() {
    if (!detail || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await enqueue(detail.id, async latest => {
        const updated = await api.reEnrich(latest.id);
        onPollsReset?.();
        applyUpdatedDetail(updated);
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '重新生成 AI 摘要失败，请重试。');
    } finally {
      setActionBusy(false);
    }
  }

  async function handlePromoteToDocument() {
    if (!detail || actionBusy || promotingId) return;
    if (entryBusy || tagBusy) {
      setActionError('正在保存卡片，请稍后再转为文章。');
      return;
    }
    if (editingEntryId || entryInput.trim()) {
      setActionError(editingEntryId ? '请先保存或取消追记修改，再转为文章。' : '请先提交或清空追记，再转为文章。');
      return;
    }
    if (newTagInput.trim()) {
      setActionError('请先添加或清空标签，再转为文章。');
      return;
    }
    const version = departureVersion.current;
    setPromotingId(detail.id);
    setActionError(null);
    try {
      // 失焦保存和转文章共用卡片队列，前一次写入失败时不能用旧标题继续。
      await enqueue(detail.id, async latest => {
        if (version !== departureVersion.current || latest.trashedAt !== null) return;
        if (isTitleDirty()) {
          setActionError('请先保存卡片标题，再转为文章。');
          return;
        }
        let clientOperationId = promoteOpIdsRef.current.get(latest.id);
        if (!clientOperationId) {
          clientOperationId = crypto.randomUUID();
          promoteOpIdsRef.current.set(latest.id, clientOperationId);
        }
        const result = await api.promoteToDocument(latest.id, { clientOperationId });
        promoteOpIdsRef.current.delete(latest.id);
        void client.invalidateQueries({ queryKey: queryKeys.documents.tree });
        // 文档已经创建，但用户可能已切到别的卡片或关闭详情。
        if (version !== departureVersion.current) return;
        onPromotedDocument?.(result.documentId);
        onClose();
      });
    } catch (error) {
      if (version !== departureVersion.current) return;
      setActionError(error instanceof Error ? error.message : '转为知识库文章失败，请重试。');
    } finally {
      setPromotingId(undefined);
    }
  }

  async function handleTrash() {
    if (!detail || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await enqueue(detail.id, async latest => {
        if (onTrashed) {
          await onTrashed(latest);
        } else {
          const trashed = await api.trash(latest.id);
          applyUpdatedDetail(trashed);
        }
        onClose();
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '移入回收站失败，请重试。');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRestore() {
    if (!detail || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await enqueue(detail.id, async latest => {
        const restored = await api.restore(latest.id);
        applyUpdatedDetail(restored);
        onClose();
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '恢复失败，请重试。');
    } finally {
      setActionBusy(false);
    }
  }

  async function handlePermanentDelete() {
    if (!detail || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await enqueue(detail.id, async latest => {
        await api.deletePermanently(latest.id);
        removeCaptureFromLists(client, latest.id);
        client.removeQueries({ queryKey: queryKeys.captures.detail(latest.id) });
        invalidateCaptureCounts(client);
        setConfirmPermanentDelete(false);
        onClose();
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '永久删除失败，请重试。');
    } finally {
      setActionBusy(false);
    }
  }

  const promoting = promotingId !== undefined && promotingId === captureId;
  return {
    promoting,
    titleDraft,
    setTitleDraft,
    titleStatus,
    setTitleStatus,
    newTagInput,
    setNewTagInput,
    tagBusy: tagBusy || promoting,
    entryInput,
    setEntryInput,
    entryBusy: entryBusy || promoting,
    editingEntryId,
    setEditingEntryId,
    editingEntryText,
    setEditingEntryText,
    actionBusy: actionBusy || promotingId !== undefined,
    actionError,
    setActionError,
    confirmPermanentDelete,
    setConfirmPermanentDelete,
    hasPendingMutation,
    resetDraftState,
    saveTitleIfDirty,
    requestClose,
    requestSelectId,
    togglePin,
    toggleArchive,
    handleAddTag,
    handleRemoveTag,
    handleAddEntry,
    handleSaveEntryEdit,
    handleDeleteEntry,
    handleRefreshSnapshot,
    handleReEnrich,
    handlePromoteToDocument,
    handleTrash,
    handleRestore,
    handlePermanentDelete,
  };
}
