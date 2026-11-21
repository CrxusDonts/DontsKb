import { Button, IconButton } from '@dontskb/ui/kit/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dontskb/ui/kit/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Input } from '@dontskb/ui/kit/input';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArchiveRestore,
  Bot,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FilePlus2,
  Hash,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  SendHorizontal,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { isImeComposing } from '../../../ui/ime';
import { InlineNotice } from '../../../ui/inline-notice';
import { useProtectedImage } from '../../assets/asset-content';
import { ZoomableImage } from '../../media/image-viewer';
import { type CaptureApi, type CaptureCard, type CaptureDetail, captureKeys, useCaptureApi } from '../capture-api';
import { updateCaptureCaches } from '../capture-cache';
import { normalizeTagInput } from '../composing/capture-tags';
import { CaptureImage, clampedAspectRatio } from '../listing/capture-card';
import { captureCardCopy, captureHostname, captureKindLabels, formatCaptureShortTime } from '../listing/capture-copy';
import { buildCaptureExportMarkdown, CaptureMarkdownReader } from './capture-markdown-reader';

function ProtectedDetailImage({ assetId, alt }: { assetId: string; alt: string }) {
  const image = useProtectedImage(assetId);
  if (!image.url) {
    return (
      <div className="flex min-h-[260px] w-full items-center justify-center rounded-kb-card bg-kb-subtle text-sm text-kb-fg-faint">
        正在加载图片…
      </div>
    );
  }
  return (
    <ZoomableImage
      src={image.url}
      alt={alt}
      crossOrigin="anonymous"
      referrerPolicy="no-referrer"
      onError={() => image.onError(image.version)}
    />
  );
}

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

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
  onPromotedDocument?: (documentId: string) => void;
  onTrashed?: (capture: CaptureDetail) => void;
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

  // 当快照或 AI 理解处于 pending 时，轻量轮询详情直到就绪
  useEffect(() => {
    if (!detail || !captureId) return;
    const isPending = detail.snapshot?.status === 'pending' || detail.enrichment?.status === 'pending';
    if (!isPending) return;
    const timer = window.setInterval(() => {
      void api
        .get(captureId)
        .then(fresh => updateCaptureCaches(client, fresh))
        .catch(() => undefined);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [api, captureId, client, detail]);

  const currentIndex = captureId ? items.findIndex(item => item.id === captureId) : -1;
  const prevItem = currentIndex > 0 ? items[currentIndex - 1] : undefined;
  const nextItem = currentIndex >= 0 && currentIndex < items.length - 1 ? items[currentIndex + 1] : undefined;

  // 状态控制
  const [titleDraft, setTitleDraft] = useState('');
  const [titleStatus, setTitleStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [linkViewMode, setLinkViewMode] = useState<'reader' | 'raw'>('reader');
  const [activeAssetIndex, setActiveAssetIndex] = useState(0);
  const [newTagInput, setNewTagInput] = useState('');
  const [tagBusy, setTagBusy] = useState(false);
  const [entryInput, setEntryInput] = useState('');
  const [entryBusy, setEntryBusy] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editingEntryText, setEditingEntryText] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [confirmPermanentDelete, setConfirmPermanentDelete] = useState(false);
  const [enrichmentExpanded, setEnrichmentExpanded] = useState(true);

  const titleComposing = useRef(false);
  const tagComposing = useRef(false);
  const entryComposing = useRef(false);
  const editEntryComposing = useRef(false);

  // 切换卡片时重置局部草稿与视图状态
  useEffect(() => {
    setActiveAssetIndex(0);
    setNewTagInput('');
    setEntryInput('');
    setEditingEntryId(null);
    setEditingEntryText('');
    setActionError(null);
    setTitleStatus('idle');
    setCopiedMarkdown(false);
    setConfirmPermanentDelete(false);
  }, [captureId]);

  useEffect(() => {
    if (!detail) return;
    setTitleDraft(detail.title ?? '');
    setLinkViewMode(detail.snapshot?.hasReadableContent && detail.snapshot?.readableMarkdown ? 'reader' : 'raw');
  }, [detail?.id, detail?.title, detail?.snapshot?.hasReadableContent, Boolean(detail?.snapshot?.readableMarkdown)]);

  // J/K/←/→ 切换上一张 / 下一张卡片
  useEffect(() => {
    if (!open || !onSelectId || agentOpen || confirmPermanentDelete) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (isImeComposing(event) || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (isTypingElement(event.target)) return;
      if ((event.key === 'j' || event.key === 'J' || event.key === 'ArrowRight') && nextItem) {
        event.preventDefault();
        onSelectId(nextItem.id);
      } else if ((event.key === 'k' || event.key === 'K' || event.key === 'ArrowLeft') && prevItem) {
        event.preventDefault();
        onSelectId(prevItem.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [agentOpen, confirmPermanentDelete, nextItem, onSelectId, open, prevItem]);

  function applyUpdatedDetail(next: CaptureDetail) {
    updateCaptureCaches(client, next);
    setActionError(null);
  }

  async function saveTitleIfDirty() {
    if (!detail || detail.trashedAt !== null) return;
    const trimmed = titleDraft.trim();
    const currentTitle = (detail.title ?? '').trim();
    if (trimmed === currentTitle) return;
    setTitleStatus('saving');
    setActionError(null);
    try {
      const updated = await api.patch(detail.id, {
        ...(trimmed ? { title: trimmed } : { clearTitle: true }),
        baseRevision: detail.revision,
      });
      applyUpdatedDetail(updated);
      setTitleDraft(updated.title ?? '');
      setTitleStatus('saved');
    } catch (error) {
      setTitleStatus('error');
      setActionError(error instanceof Error ? error.message : '标题保存失败，请重试。');
    }
  }

  async function togglePin() {
    if (!detail || detail.trashedAt !== null || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const updated = await api.patch(detail.id, {
        pinned: !detail.pinned,
        baseRevision: detail.revision,
      });
      applyUpdatedDetail(updated);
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
      const updated = await api.patch(detail.id, {
        archived: !detail.archived,
        baseRevision: detail.revision,
      });
      applyUpdatedDetail(updated);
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
    if (detail.tags.some(t => t.name.toLowerCase() === name.toLowerCase())) {
      setNewTagInput('');
      return;
    }
    setTagBusy(true);
    setActionError(null);
    try {
      const updated = await api.addTag(detail.id, name);
      applyUpdatedDetail(updated);
      setNewTagInput('');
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
      const updated = await api.removeTag(detail.id, name);
      applyUpdatedDetail(updated);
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
      const updated = await api.addEntry(detail.id, body);
      applyUpdatedDetail(updated);
      setEntryInput('');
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
      const updated = await api.updateEntry(detail.id, entryId, body);
      applyUpdatedDetail(updated);
      setEditingEntryId(null);
      setEditingEntryText('');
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
      const updated = await api.deleteEntry(detail.id, entryId);
      applyUpdatedDetail(updated);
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
      const updated = await api.refreshSnapshot(detail.id);
      applyUpdatedDetail(updated);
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
      const updated = await api.reEnrich(detail.id);
      applyUpdatedDetail(updated);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '重新 AI 理解失败，请重试。');
    } finally {
      setActionBusy(false);
    }
  }

  async function handlePromoteToDocument() {
    if (!detail || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const result = await api.promoteToDocument(detail.id, {
        clientOperationId: crypto.randomUUID(),
      });
      onClose();
      onPromotedDocument?.(result.documentId);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '转为知识库文章失败，请重试。');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCopyMarkdown() {
    if (!detail) return;
    const md = buildCaptureExportMarkdown(detail);
    try {
      await navigator.clipboard?.writeText(md);
      setCopiedMarkdown(true);
      window.setTimeout(() => setCopiedMarkdown(false), 2000);
    } catch {
      setActionError('无法写入剪贴板，请手动复制正文。');
    }
  }

  async function handleTrash() {
    if (!detail || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      if (onTrashed) {
        onTrashed(detail);
      } else {
        const trashed = await api.trash(detail.id);
        applyUpdatedDetail(trashed);
      }
      onClose();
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
      const restored = await api.restore(detail.id);
      applyUpdatedDetail(restored);
      onClose();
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
      await api.deletePermanently(detail.id);
      client.removeQueries({ queryKey: captureKeys.detail(detail.id) });
      void client.invalidateQueries({ queryKey: ['captures', 'list'] });
      void client.invalidateQueries({ queryKey: captureKeys.stats });
      void client.invalidateQueries({ queryKey: captureKeys.tags });
      setConfirmPermanentDelete(false);
      onClose();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '永久删除失败，请重试。');
    } finally {
      setActionBusy(false);
    }
  }

  if (!captureId) return null;

  const copy = detail ? captureCardCopy(detail) : null;
  const hostname = detail ? captureHostname(detail) : null;
  const trashed = detail?.trashedAt !== null && detail?.trashedAt !== undefined;
  const assets = detail?.assets ?? [];
  const activeAsset = assets[activeAssetIndex] ?? assets[0];
  const hasReadable = Boolean(detail?.snapshot?.hasReadableContent && detail?.snapshot?.readableMarkdown);

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={next => {
          if (!next && !agentOpen && !confirmPermanentDelete) onClose();
        }}
      >
        <DialogContent
          size="xl"
          showCloseButton={false}
          aria-describedby={undefined}
          onEscapeKeyDown={event => {
            if (isImeComposing(event) || agentOpen || confirmPermanentDelete) {
              event.preventDefault();
            }
          }}
          className="flex h-[min(88vh,840px)] w-[min(94vw,1120px)] max-w-[1120px] flex-col overflow-hidden border border-kb-line bg-kb-surface p-0 shadow-kb-overlay max-md:inset-0 max-md:h-dvh max-md:max-h-dvh max-md:w-full max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none"
        >
          <DialogTitle className="sr-only">{copy?.title ?? '收集详情'}</DialogTitle>

          {/* 顶部灯箱工具栏 */}
          <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-kb-line px-3 sm:gap-3 sm:px-4">
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              {detail && (
                <span className="shrink-0 whitespace-nowrap rounded-full bg-kb-subtle px-2.5 py-0.5 text-[11.5px] font-medium text-kb-fg-muted">
                  {captureKindLabels[detail.kind]}
                </span>
              )}
              {items.length > 1 && onSelectId && (
                <div className="flex shrink-0 items-center gap-0.5 text-kb-fg-muted">
                  <IconButton
                    size="sm"
                    label="上一张卡片 (K)"
                    disabled={!prevItem}
                    onClick={() => prevItem && onSelectId(prevItem.id)}
                    icon={<ChevronLeft size={16} aria-hidden />}
                  />
                  <span className="shrink-0 whitespace-nowrap px-1 text-[11.5px] tabular-nums text-kb-fg-faint">
                    {currentIndex >= 0 ? `${currentIndex + 1} / ${items.length}` : ''}
                  </span>
                  <IconButton
                    size="sm"
                    label="下一张卡片 (J)"
                    disabled={!nextItem}
                    onClick={() => nextItem && onSelectId(nextItem.id)}
                    icon={<ChevronRight size={16} aria-hidden />}
                  />
                </div>
              )}
              {detail?.sourceUrl && (
                <a
                  href={detail.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                  className="hidden min-w-0 items-center gap-1 rounded-kb-control px-2 py-1 text-[12px] text-kb-fg-muted transition-colors hover:bg-kb-subtle hover:text-kb-primary sm:inline-flex"
                >
                  <span className="max-w-[200px] truncate">{hostname || detail.sourceUrl}</span>
                  <ExternalLink size={12} className="shrink-0" aria-hidden />
                </a>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
              <TooltipProvider delayDuration={300}>
                {detail && !trashed && (
                  <>
                    <Tooltip content={detail.pinned ? '取消星标' : '星标置顶'}>
                      <Button
                        size="sm"
                        variant={detail.pinned ? 'secondary' : 'ghost'}
                        disabled={actionBusy}
                        onClick={() => void togglePin()}
                        className={`shrink-0 whitespace-nowrap ${detail.pinned ? 'text-kb-primary' : ''}`}
                      >
                        <Star size={14} className={detail.pinned ? 'fill-current' : ''} aria-hidden />
                        <span className="hidden sm:inline">{detail.pinned ? '已星标' : '星标'}</span>
                      </Button>
                    </Tooltip>

                    <Tooltip content={detail.archived ? '取消归档' : '归档'}>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={actionBusy}
                        onClick={() => void toggleArchive()}
                        className="shrink-0 whitespace-nowrap"
                      >
                        {detail.archived ? <ArchiveRestore size={14} aria-hidden /> : <Archive size={14} aria-hidden />}
                        <span className="hidden sm:inline">{detail.archived ? '取消归档' : '归档'}</span>
                      </Button>
                    </Tooltip>

                    {onAskAgent && (
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label="问问 Agent"
                        onClick={() => onAskAgent(detail)}
                        className="shrink-0 whitespace-nowrap"
                      >
                        <Bot size={14} aria-hidden />
                        <span aria-hidden="true" className="hidden sm:inline">
                          问问 Agent
                        </span>
                        <span aria-hidden="true" className="sm:hidden">
                          Agent
                        </span>
                      </Button>
                    )}
                  </>
                )}

                {detail && trashed && (
                  <>
                    <Button size="sm" variant="secondary" disabled={actionBusy} onClick={() => void handleRestore()}>
                      <ArchiveRestore size={14} aria-hidden />
                      <span>恢复</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={actionBusy}
                      onClick={() => setConfirmPermanentDelete(true)}
                      className="text-kb-danger hover:bg-kb-danger-tint hover:text-kb-danger"
                    >
                      <Trash2 size={14} aria-hidden />
                      <span>永久删除</span>
                    </Button>
                  </>
                )}

                {detail && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <IconButton size="sm" label="更多操作" icon={<MoreHorizontal size={16} aria-hidden />} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {!trashed && (
                        <DropdownMenuItem disabled={actionBusy} onSelect={() => void handlePromoteToDocument()}>
                          <FilePlus2 aria-hidden />
                          <span>一键转为知识库文章</span>
                        </DropdownMenuItem>
                      )}
                      {!trashed && detail.sourceUrl && (
                        <DropdownMenuItem disabled={actionBusy} onSelect={() => void handleRefreshSnapshot()}>
                          <RefreshCw aria-hidden />
                          <span>重新抓取快照</span>
                        </DropdownMenuItem>
                      )}
                      {!trashed && (
                        <DropdownMenuItem disabled={actionBusy} onSelect={() => void handleReEnrich()}>
                          <Sparkles aria-hidden />
                          <span>重新 AI 理解</span>
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onSelect={() => void handleCopyMarkdown()}>
                        {copiedMarkdown ? <Check aria-hidden /> : <Copy aria-hidden />}
                        <span>{copiedMarkdown ? '已复制 Markdown' : '复制 Markdown'}</span>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      {!trashed ? (
                        <DropdownMenuItem tone="danger" disabled={actionBusy} onSelect={() => void handleTrash()}>
                          <Trash2 aria-hidden />
                          <span>移入回收站</span>
                        </DropdownMenuItem>
                      ) : (
                        <>
                          <DropdownMenuItem disabled={actionBusy} onSelect={() => void handleRestore()}>
                            <ArchiveRestore aria-hidden />
                            <span>恢复卡片</span>
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            tone="danger"
                            disabled={actionBusy}
                            onSelect={() => setConfirmPermanentDelete(true)}
                          >
                            <Trash2 aria-hidden />
                            <span>永久删除</span>
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}

                <Tooltip content="关闭 (Esc)">
                  <IconButton size="sm" label="关闭" onClick={onClose} icon={<X size={16} aria-hidden />} />
                </Tooltip>
              </TooltipProvider>
            </div>
          </header>

          {actionError && (
            <div className="shrink-0 border-b border-kb-line px-4 py-2">
              <InlineNotice tone="error">{actionError}</InlineNotice>
            </div>
          )}

          {/* 主体双栏区域：桌面左阅读/视觉 + 右上下文/追记；窄屏单栏纵向 */}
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
            <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden md:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)]">
              {/* 左栏：视觉/正文阅读器 */}
              <section
                aria-label="内容阅读区"
                className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto border-b border-kb-line bg-kb-bg/35 p-5 md:border-r md:border-b-0 md:p-6"
              >
                {detail.kind === 'image' && (
                  <div className="flex flex-col gap-4">
                    {activeAsset && (
                      <div className="relative overflow-hidden rounded-kb-card border border-kb-line bg-kb-surface p-2">
                        <ProtectedDetailImage assetId={activeAsset.assetId} alt={copy?.title ?? '收集图片'} />
                        {assets.length > 1 && (
                          <div className="mt-2 flex items-center justify-between text-xs text-kb-fg-faint">
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={activeAssetIndex <= 0}
                              onClick={() => setActiveAssetIndex(i => Math.max(0, i - 1))}
                            >
                              上一张
                            </Button>
                            <span>
                              {activeAssetIndex + 1} / {assets.length}
                              {activeAsset.width && activeAsset.height
                                ? ` · ${activeAsset.width}×${activeAsset.height}`
                                : ''}
                            </span>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={activeAssetIndex >= assets.length - 1}
                              onClick={() => setActiveAssetIndex(i => Math.min(assets.length - 1, i + 1))}
                            >
                              下一张
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                    {assets.length > 1 && (
                      <div className="flex flex-wrap gap-2">
                        {assets.map((asset, index) => (
                          <button
                            key={asset.assetId}
                            type="button"
                            onClick={() => setActiveAssetIndex(index)}
                            aria-label={`查看第 ${index + 1} 张图片`}
                            aria-pressed={index === activeAssetIndex}
                            className={`size-14 cursor-pointer appearance-none overflow-hidden rounded-kb-control border-2 border-solid bg-transparent p-0 transition ${
                              index === activeAssetIndex
                                ? 'border-kb-primary'
                                : 'border-kb-line opacity-75 hover:opacity-100'
                            }`}
                          >
                            <CaptureImage assetId={asset.assetId} alt={`缩略图 ${index + 1}`} />
                          </button>
                        ))}
                      </div>
                    )}
                    {detail.rawText.trim() && (
                      <p className="whitespace-pre-wrap rounded-kb-card border border-kb-line bg-kb-surface p-4 text-[14px] leading-7 text-kb-fg">
                        {detail.rawText.trim()}
                      </p>
                    )}
                  </div>
                )}

                {detail.kind === 'link' && (
                  <div className="flex min-w-0 flex-col gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Segmented
                        aria-label="链接内容视图"
                        size="sm"
                        value={linkViewMode}
                        onValueChange={value => setLinkViewMode(value as 'reader' | 'raw')}
                        options={[
                          { value: 'reader', label: '站内阅读' },
                          { value: 'raw', label: '原始输入 / 快照' },
                        ]}
                      />
                      {detail.snapshot?.status === 'pending' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs text-kb-primary">
                          <LoaderCircle size={13} className="animate-spin motion-reduce:animate-none" aria-hidden />
                          正在抓取快照…
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={actionBusy}
                          onClick={() => void handleRefreshSnapshot()}
                        >
                          <RefreshCw size={13} aria-hidden />
                          重新抓取
                        </Button>
                      )}
                    </div>

                    {linkViewMode === 'reader' ? (
                      hasReadable && detail.snapshot?.readableMarkdown ? (
                        <div className="min-w-0 rounded-kb-card border border-kb-line bg-kb-surface px-5 py-5">
                          {(detail.snapshot.siteName || detail.snapshot.author || detail.snapshot.fetchedAt) && (
                            <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-kb-line pb-3 text-xs text-kb-fg-faint">
                              {detail.snapshot.siteName && <span>{detail.snapshot.siteName}</span>}
                              {detail.snapshot.author && <span>· {detail.snapshot.author}</span>}
                              {detail.snapshot.fetchedAt && (
                                <span>· 抓取于 {formatCaptureShortTime(detail.snapshot.fetchedAt)}</span>
                              )}
                            </div>
                          )}
                          <CaptureMarkdownReader markdown={detail.snapshot.readableMarkdown} />
                        </div>
                      ) : (
                        <div className="flex flex-col gap-3 rounded-kb-card border border-dashed border-kb-line bg-kb-surface p-6 text-sm text-kb-fg-muted">
                          <p>
                            {detail.snapshot?.status === 'pending'
                              ? '正在提取网页正文，稍等片刻即可在站内纯净阅读。'
                              : detail.snapshot?.status === 'failed'
                                ? `网页快照抓取失败${detail.snapshot.errorCode ? `（${detail.snapshot.errorCode}）` : ''}，可点击右上“重新抓取”重试，或打开原始网页查看。`
                                : '该网页暂无站内提取正文，已保留原始链接与收集内容。'}
                          </p>
                          {detail.rawText.trim() && (
                            <p className="whitespace-pre-wrap rounded-kb-control bg-kb-subtle p-3.5 text-[13.5px] leading-6 text-kb-fg">
                              {detail.rawText.trim()}
                            </p>
                          )}
                        </div>
                      )
                    ) : (
                      <div className="flex flex-col gap-3 rounded-kb-card border border-kb-line bg-kb-surface p-4 text-sm">
                        {detail.snapshot?.coverAssetId && (
                          <div
                            className="overflow-hidden rounded-kb-control border border-kb-line bg-kb-subtle"
                            style={{
                              aspectRatio: String(
                                clampedAspectRatio(detail.snapshot.coverWidth, detail.snapshot.coverHeight, 16 / 9),
                              ),
                            }}
                          >
                            <CaptureImage
                              assetId={detail.snapshot.coverAssetId}
                              width={detail.snapshot.coverWidth}
                              height={detail.snapshot.coverHeight}
                              alt={copy?.title ?? '网页封面'}
                            />
                          </div>
                        )}
                        <div className="grid gap-1.5 text-xs text-kb-fg-muted">
                          {detail.snapshot?.title && (
                            <div>
                              <span className="text-kb-fg-faint">网页标题：</span>
                              <span className="text-kb-fg">{detail.snapshot.title}</span>
                            </div>
                          )}
                          {detail.snapshot?.description && (
                            <div>
                              <span className="text-kb-fg-faint">网页描述：</span>
                              <span>{detail.snapshot.description}</span>
                            </div>
                          )}
                          {detail.sourceUrl && (
                            <div className="break-all">
                              <span className="text-kb-fg-faint">原始地址：</span>
                              <a
                                href={detail.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                referrerPolicy="no-referrer"
                                className="text-kb-primary underline"
                              >
                                {detail.sourceUrl}
                              </a>
                            </div>
                          )}
                        </div>
                        {detail.rawText.trim() && (
                          <div className="border-t border-kb-line pt-3">
                            <div className="mb-1 text-xs text-kb-fg-faint">原始输入</div>
                            <p className="whitespace-pre-wrap text-[13.5px] leading-6 text-kb-fg">
                              {detail.rawText.trim()}
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {detail.kind === 'quote' && (
                  <div className="flex flex-col gap-4 rounded-kb-card border border-kb-line bg-kb-surface p-6">
                    <blockquote className="border-l-3 border-kb-primary/70 pl-4 font-kb-reading text-[16px] leading-[1.8] whitespace-pre-wrap text-kb-fg">
                      {detail.rawText.trim()}
                    </blockquote>
                    {detail.sourceUrl && (
                      <div className="flex items-center gap-2 border-t border-kb-line pt-3 text-xs text-kb-fg-muted">
                        <span>摘自：</span>
                        <a
                          href={detail.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          referrerPolicy="no-referrer"
                          className="inline-flex items-center gap-1 text-kb-primary underline"
                        >
                          <span className="break-all">{detail.sourceUrl}</span>
                          <ExternalLink size={12} aria-hidden />
                        </a>
                      </div>
                    )}
                    {assets.map((asset, index) => (
                      <ProtectedDetailImage key={asset.assetId} assetId={asset.assetId} alt={`配图 ${index + 1}`} />
                    ))}
                  </div>
                )}

                {detail.kind === 'note' && (
                  <div className="flex flex-col gap-4 rounded-kb-card border border-kb-line bg-kb-surface p-6">
                    {detail.rawText.trim() ? (
                      <p className="whitespace-pre-wrap font-kb-reading text-[15px] leading-[1.82] text-kb-fg">
                        {detail.rawText.trim()}
                      </p>
                    ) : (
                      <p className="text-sm text-kb-fg-faint">暂无正文文本</p>
                    )}
                    {assets.length > 0 && (
                      <div className="grid gap-3 pt-2">
                        {assets.map((asset, index) => (
                          <ProtectedDetailImage key={asset.assetId} assetId={asset.assetId} alt={`附图 ${index + 1}`} />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* 右栏：行内即改标题、标签、AI 理解、flomo 时间线追记 */}
              <aside aria-label="元数据与追记" className="flex min-h-0 flex-col overflow-hidden bg-kb-surface">
                <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-5">
                  {/* 行内即改即存标题 */}
                  <div className="grid gap-1">
                    <div className="flex items-center justify-between text-[11px] text-kb-fg-faint">
                      <span>标题（失焦或回车自动保存）</span>
                      <span>
                        {titleStatus === 'saving'
                          ? '保存中…'
                          : titleStatus === 'saved'
                            ? '已保存'
                            : titleStatus === 'error'
                              ? '保存失败'
                              : formatCaptureShortTime(detail.createdAt)}
                      </span>
                    </div>
                    <Input
                      aria-label="卡片标题"
                      value={titleDraft}
                      readOnly={trashed}
                      placeholder={copy?.title || '添加标题…'}
                      onCompositionStart={() => {
                        titleComposing.current = true;
                      }}
                      onCompositionEnd={() => {
                        titleComposing.current = false;
                      }}
                      onChange={event => {
                        setTitleDraft(event.target.value);
                        if (titleStatus !== 'idle') setTitleStatus('idle');
                      }}
                      onBlur={() => void saveTitleIfDirty()}
                      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                        if (event.key === 'Enter' && !titleComposing.current && !isImeComposing(event)) {
                          event.preventDefault();
                          event.currentTarget.blur();
                        }
                      }}
                      className="border-transparent bg-transparent px-1.5 text-[16px] font-medium hover:border-kb-line focus:border-kb-primary focus:bg-kb-surface"
                    />
                  </div>

                  {/* 标签增删（区分手动标签与 AI 标签） */}
                  <div className="grid gap-2">
                    <div className="text-[12px] font-medium text-kb-fg-muted">标签</div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {detail.tags.map(tag => (
                        <span
                          key={`${tag.origin}:${tag.name}`}
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[12px] ${
                            tag.origin === 'ai'
                              ? 'border-kb-primary/30 bg-kb-tint/65 text-kb-tint-fg'
                              : 'border-kb-line bg-kb-subtle text-kb-fg'
                          }`}
                        >
                          {tag.origin === 'ai' && (
                            <Sparkles size={11} className="shrink-0 text-kb-primary" aria-label="AI 自动标签" />
                          )}
                          <span>#{tag.name}</span>
                          {!trashed && (
                            <button
                              type="button"
                              disabled={tagBusy}
                              aria-label={`删除标签 ${tag.name}`}
                              onClick={() => void handleRemoveTag(tag.name)}
                              className="grid size-4 cursor-pointer appearance-none place-items-center rounded-full border-0 bg-transparent p-0 text-kb-fg-faint hover:bg-kb-fg/10 hover:text-kb-fg"
                            >
                              <X size={11} aria-hidden />
                            </button>
                          )}
                        </span>
                      ))}
                      {!trashed && (
                        <div className="inline-flex items-center gap-1">
                          <div className="relative">
                            <Hash
                              size={12}
                              className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-kb-fg-faint"
                              aria-hidden
                            />
                            <input
                              type="text"
                              aria-label="添加标签"
                              value={newTagInput}
                              disabled={tagBusy}
                              placeholder="添加标签"
                              list={existingTags.length ? 'capture-detail-tag-suggestions' : undefined}
                              onCompositionStart={() => {
                                tagComposing.current = true;
                              }}
                              onCompositionEnd={() => {
                                tagComposing.current = false;
                              }}
                              onChange={event => setNewTagInput(event.target.value)}
                              onKeyDown={event => {
                                if (event.key === 'Enter' && !tagComposing.current && !isImeComposing(event)) {
                                  event.preventDefault();
                                  void handleAddTag(newTagInput);
                                }
                              }}
                              className="h-7 w-28 rounded-full border border-dashed border-kb-line bg-transparent pr-2.5 pl-6 text-[12px] text-kb-fg placeholder:text-kb-fg-faint focus:border-kb-primary focus:outline-none"
                            />
                            {existingTags.length > 0 && (
                              <datalist id="capture-detail-tag-suggestions">
                                {existingTags
                                  .filter(tag => !detail.tags.some(existing => existing.name === tag))
                                  .map(tag => (
                                    <option key={tag} value={tag} />
                                  ))}
                              </datalist>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* AI 理解信息卡 */}
                  <div className="rounded-kb-card border border-kb-line bg-kb-subtle/45 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setEnrichmentExpanded(v => !v)}
                        className="inline-flex cursor-pointer appearance-none items-center gap-1.5 border-0 bg-transparent p-0 text-[12.5px] font-medium text-kb-fg"
                      >
                        <Sparkles size={13} className="text-kb-primary" aria-hidden />
                        <span>AI 理解与摘要</span>
                        <ChevronDown
                          size={13}
                          className={`text-kb-fg-faint transition-transform ${enrichmentExpanded ? 'rotate-180' : ''}`}
                          aria-hidden
                        />
                      </button>
                      {!trashed && (
                        <Button size="sm" variant="ghost" disabled={actionBusy} onClick={() => void handleReEnrich()}>
                          <RefreshCw size={12} aria-hidden />
                          重新理解
                        </Button>
                      )}
                    </div>
                    {enrichmentExpanded && (
                      <div className="mt-2.5 grid gap-2 text-[12.5px] leading-relaxed text-kb-fg-muted">
                        {detail.enrichment?.status === 'pending' && (
                          <div className="flex items-center gap-1.5 text-kb-primary">
                            <LoaderCircle size={13} className="animate-spin motion-reduce:animate-none" aria-hidden />
                            <span>正在分析内容并生成摘要与标签…</span>
                          </div>
                        )}
                        {detail.enrichment?.summary && <p className="text-kb-fg">{detail.enrichment.summary}</p>}
                        {detail.enrichment?.imageCaption && (
                          <div className="rounded-kb-control bg-kb-surface/80 p-2 text-[12px] text-kb-fg-muted">
                            <span className="font-medium text-kb-fg-faint">图片识别 / OCR：</span>
                            {detail.enrichment.imageCaption}
                          </div>
                        )}
                        {detail.enrichment?.status === 'failed' && (
                          <p className="text-kb-danger">
                            AI 理解失败{detail.enrichment.errorCode ? `（${detail.enrichment.errorCode}）` : ''}
                          </p>
                        )}
                        {(!detail.enrichment ||
                          (detail.enrichment.status === 'skipped' &&
                            !detail.enrichment.summary &&
                            !detail.enrichment.imageCaption)) && (
                          <p className="text-kb-fg-faint">暂无 AI 摘要，可随时点击“重新理解”生成。</p>
                        )}
                        {detail.enrichment?.modelName && (
                          <span className="text-[11px] text-kb-fg-faint">模型：{detail.enrichment.modelName}</span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* flomo 式时间线轻追记 */}
                  <div className="grid gap-3">
                    <div className="flex items-center justify-between text-[12px] font-medium text-kb-fg-muted">
                      <span>追记时间线 ({detail.entries.length})</span>
                    </div>

                    {detail.entries.length > 0 ? (
                      <ol className="relative grid gap-3 border-l border-kb-line pl-4">
                        {detail.entries.map(entry => {
                          const isEditing = editingEntryId === entry.id;
                          return (
                            <li
                              key={entry.id}
                              data-capture-entry={entry.id}
                              className="group/entry relative grid gap-1"
                            >
                              <span
                                aria-hidden
                                className="absolute top-1.5 -left-[20.5px] size-2 rounded-full border border-kb-surface bg-kb-primary/70"
                              />
                              <div className="flex items-center justify-between gap-2 text-[11px] text-kb-fg-faint">
                                <span>{formatCaptureShortTime(entry.createdAt)}</span>
                                {!trashed && !isEditing && (
                                  <div className="flex items-center gap-1 sm:opacity-0 sm:group-hover/entry:opacity-100 sm:group-focus-within/entry:opacity-100">
                                    <button
                                      type="button"
                                      aria-label="编辑追记"
                                      onClick={() => {
                                        setEditingEntryId(entry.id);
                                        setEditingEntryText(entry.body);
                                      }}
                                      className="cursor-pointer appearance-none rounded border-0 bg-transparent p-1 text-kb-fg-faint hover:bg-kb-subtle hover:text-kb-fg"
                                    >
                                      <Pencil size={12} aria-hidden />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label="删除追记"
                                      disabled={entryBusy}
                                      onClick={() => void handleDeleteEntry(entry.id)}
                                      className="cursor-pointer appearance-none rounded border-0 bg-transparent p-1 text-kb-fg-faint hover:bg-kb-danger-tint hover:text-kb-danger"
                                    >
                                      <Trash2 size={12} aria-hidden />
                                    </button>
                                  </div>
                                )}
                              </div>
                              {isEditing ? (
                                <div className="grid gap-2">
                                  <Textarea
                                    rows={2}
                                    value={editingEntryText}
                                    onCompositionStart={() => {
                                      editEntryComposing.current = true;
                                    }}
                                    onCompositionEnd={() => {
                                      editEntryComposing.current = false;
                                    }}
                                    onChange={event => setEditingEntryText(event.target.value)}
                                    onKeyDown={event => {
                                      if (
                                        event.key === 'Enter' &&
                                        !event.shiftKey &&
                                        !editEntryComposing.current &&
                                        !isImeComposing(event)
                                      ) {
                                        event.preventDefault();
                                        void handleSaveEntryEdit(entry.id);
                                      } else if (event.key === 'Escape' && !isImeComposing(event)) {
                                        event.stopPropagation();
                                        setEditingEntryId(null);
                                      }
                                    }}
                                    className="text-[13px] leading-relaxed"
                                  />
                                  <div className="flex items-center justify-end gap-1.5">
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => {
                                        setEditingEntryId(null);
                                        setEditingEntryText('');
                                      }}
                                    >
                                      取消
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="primary"
                                      disabled={entryBusy || !editingEntryText.trim()}
                                      onClick={() => void handleSaveEntryEdit(entry.id)}
                                    >
                                      保存
                                    </Button>
                                  </div>
                                </div>
                              ) : (
                                <p className="whitespace-pre-wrap text-[13px] leading-6 text-kb-fg">{entry.body}</p>
                              )}
                            </li>
                          );
                        })}
                      </ol>
                    ) : (
                      <p className="text-[12.5px] text-kb-fg-faint">还没有追记，随时记下当下想法或延伸灵感。</p>
                    )}
                  </div>
                </div>

                {/* 底部常驻轻量追记输入框 */}
                {!trashed && (
                  <div className="shrink-0 border-t border-kb-line bg-kb-bg/40 p-3.5">
                    <div className="flex items-end gap-2 rounded-kb-card border border-kb-line bg-kb-surface px-3 py-2 focus-within:border-kb-primary">
                      <Textarea
                        aria-label="添加追记"
                        rows={2}
                        disabled={entryBusy}
                        value={entryInput}
                        placeholder="写一条追记…（Enter 发送，Shift+Enter 换行）"
                        onCompositionStart={() => {
                          entryComposing.current = true;
                        }}
                        onCompositionEnd={() => {
                          entryComposing.current = false;
                        }}
                        onChange={event => setEntryInput(event.target.value)}
                        onKeyDown={event => {
                          if (
                            event.key === 'Enter' &&
                            !event.shiftKey &&
                            !entryComposing.current &&
                            !isImeComposing(event)
                          ) {
                            event.preventDefault();
                            void handleAddEntry();
                          }
                        }}
                        className="min-h-[42px] flex-1 resize-none border-0 bg-transparent p-0 text-[13px] leading-6 shadow-none focus-visible:ring-0"
                      />
                      <IconButton
                        size="sm"
                        variant="primary"
                        label="发送追记"
                        disabled={entryBusy || !entryInput.trim()}
                        onClick={() => void handleAddEntry()}
                        icon={<SendHorizontal size={14} aria-hidden />}
                      />
                    </div>
                  </div>
                )}
              </aside>
            </div>
          )}
          {agentOpen ? agentPanel : null}
        </DialogContent>
      </Dialog>

      {/* 回收站永久删除二次确认 */}
      <Dialog open={confirmPermanentDelete} onOpenChange={setConfirmPermanentDelete}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>永久删除这张卡片？</DialogTitle>
            <DialogDescription>永久删除后无法恢复，相关追记与快照内容也会一并清除。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmPermanentDelete(false)}>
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
