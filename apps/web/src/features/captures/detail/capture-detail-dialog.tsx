import { Button } from '@dontskb/ui/kit/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dontskb/ui/kit/dialog';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { isImeComposing } from '../../../ui/ime';
import { InlineNotice } from '../../../ui/inline-notice';
import { type CaptureApi, type CaptureCard, type CaptureDetail, captureKeys, useCaptureApi } from '../capture-api';
import { updateCaptureCaches } from '../capture-cache';
import { captureCardCopy, captureHostname } from '../listing/capture-copy';
import { CaptureDetailHeader } from './capture-detail-header';
import { CaptureDetailReader } from './capture-detail-reader';
import { CaptureDetailTimeline } from './capture-detail-timeline';
import { buildCaptureExportMarkdown } from './capture-markdown-reader';
import { useCaptureDetailMutations } from './use-capture-detail-mutations';

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

const MAX_DETAIL_POLL_TICKS = 24;

export function CaptureDetailDialog({
  api: override,
  captureId,
  items = [],
  existingTags = [],
  agentOpen = false,
  agentPanel,
  onClose,
  onSelectId,
  onAskAgent,
  onToggleAgent,
  onPromotedDocument,
  onTrashed,
}: {
  api?: CaptureApi | undefined;
  captureId: string | null;
  items?: readonly CaptureCard[];
  existingTags?: readonly string[];
  agentOpen?: boolean;
  agentPanel?: ReactNode;
  onClose: () => void;
  onSelectId?: (id: string) => void;
  onAskAgent?: (capture: CaptureDetail) => void;
  onToggleAgent?: (capture: CaptureDetail) => void;
  onPromotedDocument?: (documentId: string) => void;
  onTrashed?: (capture: CaptureDetail) => void | Promise<void>;
}) {
  const api = useCaptureApi(override);
  const client = useQueryClient();
  const open = Boolean(captureId);

  const detailQuery = useQuery({
    queryKey: captureKeys.detail(captureId ?? ''),
    queryFn: ({ signal }) => api.get(captureId!, signal),
    enabled: Boolean(captureId),
    refetchOnWindowFocus: false,
  });

  const detail = detailQuery.data;

  const [linkViewMode, setLinkViewMode] = useState<'reader' | 'raw'>('reader');
  const [activeAssetIndex, setActiveAssetIndex] = useState(0);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [enrichmentExpanded, setEnrichmentExpanded] = useState(true);
  const [narrowAgentTab, setNarrowAgentTab] = useState<'detail' | 'agent'>('detail');
  const [pollEpoch, setPollEpoch] = useState(0);

  const pollCountRef = useRef(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const titleFocusedRef = useRef(false);
  const initializedLinkModeIdRef = useRef<string | null>(null);
  const syncedTitleIdRef = useRef<string | null>(null);

  const mutations = useCaptureDetailMutations({
    api,
    captureId,
    detail,
    onClose,
    onSelectId,
    onPromotedDocument,
    onTrashed,
    onPollsReset: () => {
      pollCountRef.current = 0;
      setPollEpoch(epoch => epoch + 1);
    },
  });

  const {
    titleDraft,
    setTitleDraft,
    titleStatus,
    setTitleStatus,
    newTagInput,
    setNewTagInput,
    tagBusy,
    entryInput,
    setEntryInput,
    entryBusy,
    editingEntryId,
    setEditingEntryId,
    editingEntryText,
    setEditingEntryText,
    actionBusy,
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
  } = mutations;

  useEffect(() => () => clearTimeout(copyTimerRef.current), []);

  // 切换卡片时重置局部草稿与视图状态
  useEffect(() => {
    setActiveAssetIndex(0);
    setCopiedMarkdown(false);
    setNarrowAgentTab(agentOpen ? 'agent' : 'detail');
    pollCountRef.current = 0;
    initializedLinkModeIdRef.current = null;
    syncedTitleIdRef.current = null;
    titleFocusedRef.current = false;
    resetDraftState();
  }, [captureId]);

  useEffect(() => {
    setNarrowAgentTab(agentOpen ? 'agent' : 'detail');
  }, [agentOpen]);

  // 仅在切换至新卡片或服务端标题更新且非聚焦编辑时同步本地标题；仅首次加载该卡时初始化阅读模式
  useEffect(() => {
    if (!detail) return;
    if (initializedLinkModeIdRef.current !== detail.id) {
      initializedLinkModeIdRef.current = detail.id;
      setLinkViewMode(detail.snapshot?.hasReadableContent && detail.snapshot?.readableMarkdown ? 'reader' : 'raw');
    }
    if (syncedTitleIdRef.current !== detail.id || !titleFocusedRef.current) {
      syncedTitleIdRef.current = detail.id;
      setTitleDraft(detail.title ?? '');
    }
  }, [detail?.id, detail?.title, detail?.snapshot?.hasReadableContent, Boolean(detail?.snapshot?.readableMarkdown)]);

  // 当快照或 AI 理解处于 pending 时，带取消信号与次数上限轻量轮询
  const detailPending = Boolean(
    detail && (detail.snapshot?.status === 'pending' || detail.enrichment?.status === 'pending'),
  );
  useEffect(() => {
    if (!captureId || !detailPending) return;
    const controller = new AbortController();
    const timer = window.setInterval(() => {
      if (pollCountRef.current >= MAX_DETAIL_POLL_TICKS) {
        window.clearInterval(timer);
        return;
      }
      pollCountRef.current += 1;
      void api
        .get(captureId, controller.signal)
        .then(fresh => {
          if (controller.signal.aborted || hasPendingMutation(captureId)) return;
          const cached = client.getQueryData<CaptureDetail>(captureKeys.detail(captureId));
          if (cached && fresh.revision < cached.revision) return;
          updateCaptureCaches(client, fresh);
        })
        .catch(() => undefined);
    }, 2500);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [api, captureId, client, detailPending, hasPendingMutation, pollEpoch]);

  const currentIndex = captureId ? items.findIndex(item => item.id === captureId) : -1;
  const prevItem = currentIndex > 0 ? items[currentIndex - 1] : undefined;
  const nextItem = currentIndex >= 0 && currentIndex < items.length - 1 ? items[currentIndex + 1] : undefined;

  // J/K/←/→ 切换上一张 / 下一张卡片（打开菜单或嵌入 Agent 时屏蔽）
  useEffect(() => {
    if (!open || !onSelectId || agentOpen || confirmPermanentDelete) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (isImeComposing(event) || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (isTypingElement(event.target)) return;
      if (document.querySelector('[role="menu"]')) return;
      if ((event.key === 'j' || event.key === 'J' || event.key === 'ArrowRight') && nextItem) {
        event.preventDefault();
        requestSelectId(nextItem.id);
      } else if ((event.key === 'k' || event.key === 'K' || event.key === 'ArrowLeft') && prevItem) {
        event.preventDefault();
        requestSelectId(prevItem.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [agentOpen, confirmPermanentDelete, nextItem, onSelectId, open, prevItem]);

  // ⌘J / Ctrl+J 在灯箱内切换内嵌 Agent 栏
  const agentHandler = onToggleAgent ?? onAskAgent;
  useEffect(() => {
    if (!open || !detail || confirmPermanentDelete || !agentHandler) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (isImeComposing(event)) return;
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== 'j') return;
      event.preventDefault();
      event.stopPropagation();
      agentHandler(detail);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [agentHandler, confirmPermanentDelete, detail, open]);

  async function handleCopyMarkdown() {
    if (!detail) return;
    const md = buildCaptureExportMarkdown(detail);
    try {
      await navigator.clipboard?.writeText(md);
      setCopiedMarkdown(true);
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedMarkdown(false), 2000);
    } catch {
      setActionError('无法写入剪贴板，请手动复制正文。');
    }
  }

  if (!captureId) return null;

  const copy = detail ? captureCardCopy(detail) : null;
  const hostname = detail ? captureHostname(detail) : null;
  const trashed = detail?.trashedAt !== null && detail?.trashedAt !== undefined;
  const showAgentPane = Boolean(agentOpen && agentPanel);
  const hideDetailOnNarrowAgent = showAgentPane && narrowAgentTab === 'agent';

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={next => {
          if (!next && !confirmPermanentDelete) requestClose();
        }}
      >
        <DialogContent
          size="xl"
          showCloseButton={false}
          aria-describedby={undefined}
          onEscapeKeyDown={event => {
            if (isImeComposing(event) || confirmPermanentDelete || document.querySelector('[role="menu"]')) {
              event.preventDefault();
            }
          }}
          className={`flex h-[min(88vh,840px)] flex-col overflow-hidden border border-kb-line bg-kb-surface p-0 shadow-kb-overlay max-md:inset-0 max-md:h-dvh max-md:max-h-dvh max-md:w-full max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none ${
            showAgentPane ? 'w-[min(96vw,1380px)] max-w-[1380px]' : 'w-[min(94vw,1120px)] max-w-[1120px]'
          }`}
        >
          <DialogTitle className="sr-only">{copy?.title ?? '收集详情'}</DialogTitle>

          <CaptureDetailHeader
            detail={detail}
            hostname={hostname}
            trashed={trashed}
            items={items}
            currentIndex={currentIndex}
            prevItem={prevItem}
            nextItem={nextItem}
            actionBusy={actionBusy}
            agentOpen={agentOpen}
            hasAgentAction={Boolean(agentHandler)}
            copiedMarkdown={copiedMarkdown}
            onSelectId={onSelectId ? id => requestSelectId(id) : undefined}
            onTogglePin={() => void togglePin()}
            onToggleArchive={() => void toggleArchive()}
            onToggleAgent={() => detail && agentHandler?.(detail)}
            onRestore={() => void handleRestore()}
            onOpenDeleteConfirm={() => setConfirmPermanentDelete(true)}
            onPromoteToDocument={() => void handlePromoteToDocument()}
            onRefreshSnapshot={() => void handleRefreshSnapshot()}
            onReEnrich={() => void handleReEnrich()}
            onCopyMarkdown={() => void handleCopyMarkdown()}
            onTrash={() => void handleTrash()}
            onClose={requestClose}
          />

          {actionError && (
            <div className="shrink-0 border-b border-kb-line px-4 py-2">
              <InlineNotice tone="error">{actionError}</InlineNotice>
            </div>
          )}

          {showAgentPane && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-kb-line bg-kb-subtle/50 px-3 py-1.5 lg:hidden">
              <Segmented
                aria-label="详情视图切换"
                size="sm"
                value={narrowAgentTab}
                onValueChange={value => setNarrowAgentTab(value as 'detail' | 'agent')}
                options={[
                  { value: 'detail', label: '卡片详情' },
                  { value: 'agent', label: 'Agent 对话' },
                ]}
              />
            </div>
          )}

          {detailQuery.isPending ? (
            <div className="grid flex-1 gap-6 overflow-auto p-6 md:grid-cols-[1.35fr_1fr]">
              <Skeleton className="h-72 rounded-kb-card" />
              <div className="grid content-start gap-4">
                <Skeleton className="h-9 w-3/4" />
                <Skeleton className="h-28" />
                <Skeleton className="h-44" />
              </div>
            </div>
          ) : detailQuery.isError || !detail ? (
            <div className="flex flex-1 items-center justify-center p-6">
              <InlineNotice
                tone="error"
                action={
                  <Button size="sm" variant="secondary" onClick={() => void detailQuery.refetch()}>
                    重试
                  </Button>
                }
              >
                {detailQuery.error instanceof Error ? detailQuery.error.message : '卡片可能已被删除或暂不可访问。'}
              </InlineNotice>
            </div>
          ) : (
            <div
              className={
                showAgentPane
                  ? hideDetailOnNarrowAgent
                    ? 'flex min-h-0 flex-1 flex-col overflow-hidden lg:grid lg:grid-cols-[minmax(0,1.25fr)_minmax(290px,0.9fr)_minmax(320px,380px)]'
                    : 'flex min-h-0 flex-1 flex-col overflow-y-auto md:grid md:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)] md:overflow-hidden lg:grid-cols-[minmax(0,1.25fr)_minmax(290px,0.9fr)_minmax(320px,380px)]'
                  : 'flex min-h-0 flex-1 flex-col overflow-y-auto md:grid md:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)] md:overflow-hidden'
              }
            >
              <CaptureDetailReader
                detail={detail}
                copyTitle={copy?.title ?? ''}
                linkViewMode={linkViewMode}
                onLinkViewModeChange={setLinkViewMode}
                activeAssetIndex={activeAssetIndex}
                onActiveAssetIndexChange={setActiveAssetIndex}
                actionBusy={actionBusy}
                onRefreshSnapshot={() => void handleRefreshSnapshot()}
                className={hideDetailOnNarrowAgent ? 'max-lg:hidden' : undefined}
              />

              <CaptureDetailTimeline
                detail={detail}
                copyTitle={copy?.title ?? ''}
                trashed={trashed}
                existingTags={existingTags}
                titleDraft={titleDraft}
                titleStatus={titleStatus}
                onTitleChange={value => {
                  setTitleDraft(value);
                  if (titleStatus !== 'idle') setTitleStatus('idle');
                }}
                onTitleBlur={() => void saveTitleIfDirty()}
                onTitleFocusChange={focused => {
                  titleFocusedRef.current = focused;
                }}
                newTagInput={newTagInput}
                onNewTagInputChange={setNewTagInput}
                tagBusy={tagBusy}
                onAddTag={raw => void handleAddTag(raw)}
                onRemoveTag={name => void handleRemoveTag(name)}
                enrichmentExpanded={enrichmentExpanded}
                onToggleEnrichment={() => setEnrichmentExpanded(v => !v)}
                actionBusy={actionBusy}
                onReEnrich={() => void handleReEnrich()}
                entryInput={entryInput}
                onEntryInputChange={setEntryInput}
                entryBusy={entryBusy}
                onAddEntry={() => void handleAddEntry()}
                editingEntryId={editingEntryId}
                editingEntryText={editingEntryText}
                onStartEditEntry={(entryId, body) => {
                  setEditingEntryId(entryId);
                  setEditingEntryText(body);
                }}
                onCancelEditEntry={() => {
                  setEditingEntryId(null);
                  setEditingEntryText('');
                }}
                onEditingEntryTextChange={setEditingEntryText}
                onSaveEntryEdit={entryId => void handleSaveEntryEdit(entryId)}
                onDeleteEntry={entryId => void handleDeleteEntry(entryId)}
                className={hideDetailOnNarrowAgent ? 'max-lg:hidden' : undefined}
              />

              {showAgentPane && (
                <aside
                  aria-label="收集卡片 Agent"
                  className={`flex min-h-0 flex-col overflow-hidden border-kb-line bg-kb-surface lg:border-l ${
                    narrowAgentTab === 'agent' ? 'flex-1' : 'max-lg:hidden'
                  }`}
                >
                  {agentPanel}
                </aside>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 回收站永久删除二次确认 */}
      <Dialog
        open={confirmPermanentDelete}
        onOpenChange={nextOpen => {
          if (!nextOpen && !actionBusy) setConfirmPermanentDelete(false);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>永久删除这张卡片？</DialogTitle>
            <DialogDescription>永久删除后无法恢复，相关追记与快照内容也会一并清除。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" disabled={actionBusy} onClick={() => setConfirmPermanentDelete(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={actionBusy}
              onClick={() => void handlePermanentDelete()}
              className="bg-kb-danger text-white hover:bg-kb-danger/90"
            >
              确认永久删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
