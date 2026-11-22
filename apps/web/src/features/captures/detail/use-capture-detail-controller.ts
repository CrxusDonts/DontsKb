import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { queryKeys } from '../../../app/query-keys';
import { isImeComposing } from '../../../ui/ime';
import { type CaptureApi, type CaptureCard, type CaptureDetail } from '../capture-api';
import { updateCaptureCaches } from '../capture-cache';
import { captureCardCopy, captureHostname } from '../listing/capture-copy';
import { buildCaptureExportMarkdown } from './capture-markdown-reader';
import { useCaptureDetailMutations } from './use-capture-detail-mutations';

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

const MAX_DETAIL_POLL_TICKS = 24;

export function useCaptureDetailController({
  api,
  captureId,
  items = [],
  agentOpen = false,
  paused = false,
  closeOnEscape = false,
  onClose,
  onSelectId,
  onAskAgent,
  onToggleAgent,
  onPromotedDocument,
  onTrashed,
}: {
  api: CaptureApi;
  captureId: string | null;
  items?: readonly CaptureCard[];
  agentOpen?: boolean;
  paused?: boolean;
  closeOnEscape?: boolean;
  onClose: () => void;
  onSelectId?: ((id: string) => void) | undefined;
  onAskAgent?: ((capture: CaptureDetail) => void) | undefined;
  onToggleAgent?: ((capture: CaptureDetail) => void) | undefined;
  onPromotedDocument?: ((documentId: string) => void) | undefined;
  onTrashed?: ((capture: CaptureDetail) => void | Promise<void>) | undefined;
}) {
  const client = useQueryClient();
  const open = Boolean(captureId);

  const detailQuery = useQuery({
    queryKey: queryKeys.captures.detail(captureId ?? ''),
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

  const onPollsReset = useCallback(() => {
    pollCountRef.current = 0;
    setPollEpoch(epoch => epoch + 1);
  }, []);

  const mutations = useCaptureDetailMutations({
    api,
    captureId,
    detail,
    onClose,
    onSelectId,
    onPromotedDocument,
    onTrashed,
    onPollsReset,
  });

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
    mutations.resetDraftState();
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
      mutations.setTitleDraft(detail.title ?? '');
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
          if (controller.signal.aborted || mutations.hasPendingMutation(captureId)) return;
          const cached = client.getQueryData<CaptureDetail>(queryKeys.captures.detail(captureId));
          if (cached && fresh.revision < cached.revision) return;
          updateCaptureCaches(client, fresh);
        })
        .catch(() => undefined);
    }, 2500);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [api, captureId, client, detailPending, mutations.hasPendingMutation, pollEpoch]);

  const currentIndex = captureId ? items.findIndex(item => item.id === captureId) : -1;
  const prevItem = currentIndex > 0 ? items[currentIndex - 1] : undefined;
  const nextItem = currentIndex >= 0 && currentIndex < items.length - 1 ? items[currentIndex + 1] : undefined;

  // J/K/←/→ 切换上一张 / 下一张卡片（打开菜单或嵌入 Agent 时屏蔽）
  useEffect(() => {
    if (paused || !open || !onSelectId || agentOpen || mutations.confirmPermanentDelete) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (isImeComposing(event) || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (isTypingElement(event.target)) return;
      if (document.querySelector('[role="menu"], [role="listbox"]')) return;
      if ((event.key === 'j' || event.key === 'J' || event.key === 'ArrowRight') && nextItem) {
        event.preventDefault();
        mutations.requestSelectId(nextItem.id);
      } else if ((event.key === 'k' || event.key === 'K' || event.key === 'ArrowLeft') && prevItem) {
        event.preventDefault();
        mutations.requestSelectId(prevItem.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [agentOpen, mutations.confirmPermanentDelete, nextItem, onSelectId, open, paused, prevItem]);

  // ⌘J / Ctrl+J 切换内嵌 Agent 栏
  const agentHandler = onToggleAgent ?? onAskAgent;
  useEffect(() => {
    if (paused || !open || !detail || mutations.confirmPermanentDelete || !agentHandler) return;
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
  }, [agentHandler, detail, mutations.confirmPermanentDelete, open, paused]);

  // 行内阅读面板支持 Esc 关闭（仅无弹窗/菜单/输入焦点或非输入状态时）
  useEffect(() => {
    if (!closeOnEscape || paused || !open || mutations.confirmPermanentDelete) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || isImeComposing(event)) return;
      if (document.querySelector('[role="dialog"], dialog[open], [role="menu"], [data-slot="popover-content"]')) return;
      if (isTypingElement(event.target)) return;
      event.preventDefault();
      mutations.requestClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeOnEscape, mutations.confirmPermanentDelete, open, paused]);

  async function handleCopyMarkdown() {
    if (!detail) return;
    const md = buildCaptureExportMarkdown(detail);
    try {
      await navigator.clipboard?.writeText(md);
      setCopiedMarkdown(true);
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedMarkdown(false), 2000);
    } catch {
      mutations.setActionError('无法写入剪贴板，请手动复制正文。');
    }
  }

  const copy = detail ? captureCardCopy(detail) : null;
  const hostname = detail ? captureHostname(detail) : null;
  const trashed = detail?.trashedAt !== null && detail?.trashedAt !== undefined;

  return {
    open,
    detailQuery,
    detail,
    copy,
    hostname,
    trashed,
    currentIndex,
    prevItem,
    nextItem,
    linkViewMode,
    setLinkViewMode,
    activeAssetIndex,
    setActiveAssetIndex,
    copiedMarkdown,
    enrichmentExpanded,
    setEnrichmentExpanded,
    narrowAgentTab,
    setNarrowAgentTab,
    titleFocusedRef,
    agentHandler,
    handleCopyMarkdown,
    mutations,
  };
}
