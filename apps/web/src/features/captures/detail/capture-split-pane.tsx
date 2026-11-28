import { Button, IconButton } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Kbd } from '@dontskb/ui/kit/kbd';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FilePlus2,
  LoaderCircle,
  Maximize2,
  MoreHorizontal,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { InlineNotice } from '../../../ui/inline-notice';
import { type CaptureApi, type CaptureCard, type CaptureDetail, useCaptureApi } from '../capture-api';
import { captureKindLabels, formatCaptureShortTime } from '../listing/capture-copy';
import { CaptureDetailReader } from './capture-detail-reader';
import {
  CaptureAiSummaryCard,
  CaptureDeleteConfirmDialog,
  CaptureEntryComposer,
  CaptureEntryTimeline,
  CaptureInlineTitleField,
  CaptureTagEditor,
} from './capture-detail-sections';
import { useCaptureDetailController } from './use-capture-detail-controller';

export function CaptureSplitPane({
  api: override,
  captureId,
  items = [],
  existingTags = [],
  agentOpen = false,
  agentPanel,
  onClose,
  onSelectId,
  onExpandDialog,
  onToggleAgent,
  onPromotedDocument,
  onTrashed,
}: {
  api?: CaptureApi | undefined;
  captureId: string;
  items?: readonly CaptureCard[];
  existingTags?: readonly string[];
  agentOpen?: boolean;
  agentPanel?: ReactNode;
  onClose: () => void;
  onSelectId?: (id: string) => void;
  onExpandDialog?: () => void;
  onToggleAgent?: (capture: CaptureDetail) => void;
  onPromotedDocument?: (documentId: string) => void;
  onTrashed?: (capture: CaptureDetail) => void | Promise<void>;
}) {
  const api = useCaptureApi(override);
  const controller = useCaptureDetailController({
    api,
    captureId,
    items,
    agentOpen,
    closeOnEscape: true,
    onClose,
    onSelectId,
    onToggleAgent,
    onPromotedDocument,
    onTrashed,
  });

  const {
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
    titleFocusedRef,
    agentHandler,
    handleCopyMarkdown,
    mutations,
  } = controller;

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
    confirmPermanentDelete,
    setConfirmPermanentDelete,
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

  const showAgentView = Boolean(agentOpen && agentPanel);
  const statusToneClass =
    detail?.snapshot?.status === 'pending' || detail?.enrichment?.status === 'pending'
      ? 'bg-kb-warning'
      : detail?.snapshot?.status === 'failed'
        ? 'bg-kb-danger'
        : 'bg-kb-success';

  const statusText = detail
    ? `${captureKindLabels[detail.kind]} · ${
        detail.kind === 'link'
          ? detail.snapshot?.hasReadableContent
            ? '已抓取快照'
            : detail.snapshot?.status === 'pending'
              ? '抓取快照中'
              : '链接记录'
          : '原始记录'
      }`
    : '正在读取…';

  return (
    <>
      <section
        aria-label="收集卡片阅读与整理"
        data-capture-split-pane
        className="kb-content-enter flex h-full w-[440px] shrink-0 flex-col border-l border-kb-line/70 bg-kb-paper"
      >
        <TooltipProvider delayDuration={300}>
          <header className="flex h-[46px] shrink-0 items-center justify-between gap-2 border-b border-kb-line/70 bg-kb-paper pr-3 pl-4">
            <div className="flex min-w-0 items-center gap-2 text-[12px] text-kb-fg-muted">
              {showAgentView && detail ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="-ml-1.5 px-2 text-kb-fg"
                  onClick={() => agentHandler?.(detail)}
                >
                  <ArrowLeft size={13} aria-hidden />
                  <span>返回精读</span>
                </Button>
              ) : (
                <>
                  <span className={`size-1.5 shrink-0 rounded-full ${statusToneClass}`} aria-hidden />
                  <span className="truncate">{statusText}</span>
                </>
              )}
              {!showAgentView && items.length > 1 && onSelectId && (
                <div className="ml-1 flex shrink-0 items-center gap-0.5">
                  <IconButton
                    size="sm"
                    label="上一张卡片 (K)"
                    disabled={!prevItem}
                    onClick={() => prevItem && requestSelectId(prevItem.id)}
                    icon={<ChevronLeft size={14} aria-hidden />}
                  />
                  <span className="font-kb-mono text-[11px] tabular-nums text-kb-fg-faint">
                    {currentIndex >= 0 ? `${currentIndex + 1}/${items.length}` : ''}
                  </span>
                  <IconButton
                    size="sm"
                    label="下一张卡片 (J)"
                    disabled={!nextItem}
                    onClick={() => nextItem && requestSelectId(nextItem.id)}
                    icon={<ChevronRight size={14} aria-hidden />}
                  />
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              {detail && !trashed && (
                <Tooltip content={detail.pinned ? '取消星标' : '星标'}>
                  <IconButton
                    size="sm"
                    label={detail.pinned ? '已星标' : '星标'}
                    disabled={actionBusy}
                    onClick={() => void togglePin()}
                    className={detail.pinned ? 'bg-kb-tint text-kb-primary' : ''}
                    icon={<Star size={14} className={detail.pinned ? 'fill-current' : ''} aria-hidden />}
                  />
                </Tooltip>
              )}

              {onExpandDialog && (
                <Tooltip content="弹窗展开阅读">
                  <IconButton
                    size="sm"
                    label="弹窗展开阅读"
                    onClick={onExpandDialog}
                    icon={<Maximize2 size={14} aria-hidden />}
                  />
                </Tooltip>
              )}

              {detail && (
                <DropdownMenu>
                  <Tooltip content="更多操作">
                    <span className="inline-flex">
                      <DropdownMenuTrigger asChild>
                        <IconButton size="sm" label="更多操作" icon={<MoreHorizontal size={15} aria-hidden />} />
                      </DropdownMenuTrigger>
                    </span>
                  </Tooltip>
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
                <IconButton size="sm" label="关闭" onClick={requestClose} icon={<X size={15} aria-hidden />} />
              </Tooltip>
            </div>
          </header>

          {actionError && (
            <div className="shrink-0 border-b border-kb-line px-4 py-2">
              <InlineNotice tone="error">{actionError}</InlineNotice>
            </div>
          )}

          {showAgentView ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-kb-surface">{agentPanel}</div>
          ) : detailQuery.isPending ? (
            <div className="flex-1 space-y-4 overflow-y-auto bg-kb-paper p-5">
              <Skeleton className="h-7 w-4/5 rounded-kb-control" />
              <Skeleton className="h-4 w-1/2 rounded-kb-menu-item" />
              <Skeleton className="h-24 w-full rounded-kb-card" />
              <Skeleton className="h-48 w-full rounded-kb-card" />
            </div>
          ) : detailQuery.isError || !detail ? (
            <div className="flex flex-1 items-center justify-center bg-kb-paper p-5">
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
            <>
              <div className="flex-1 overflow-y-auto bg-kb-paper px-5 py-5">
                <div className="flex flex-col gap-4">
                  <div className="flex flex-col gap-1.5">
                    <CaptureInlineTitleField
                      compact
                      trashed={trashed}
                      copyTitle={copy?.title ?? ''}
                      createdAt={detail.createdAt}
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
                    />

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-[12px] text-kb-fg-muted">
                      {detail.sourceUrl && (
                        <>
                          <a
                            href={detail.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            referrerPolicy="no-referrer"
                            className="inline-flex max-w-[220px] items-center gap-1 truncate text-kb-fg-muted hover:text-kb-primary"
                          >
                            <span className="truncate">{hostname || detail.sourceUrl}</span>
                            <ExternalLink size={11} className="shrink-0" aria-hidden />
                          </a>
                          <span aria-hidden>·</span>
                        </>
                      )}
                      <span className="font-kb-mono text-[11.5px]">{formatCaptureShortTime(detail.createdAt)}</span>
                      {titleStatus === 'saving' && (
                        <span
                          role="status"
                          aria-label="标题保存状态"
                          title="正在保存标题…"
                          className="inline-flex items-center text-kb-fg-faint"
                        >
                          <LoaderCircle aria-hidden className="size-3 animate-spin motion-reduce:animate-none" />
                          <span className="sr-only">保存中…</span>
                        </span>
                      )}
                      {titleStatus === 'saved' && (
                        <span
                          role="status"
                          aria-label="标题保存状态"
                          title="标题已保存"
                          className="inline-flex items-center text-kb-success"
                        >
                          <Check
                            aria-hidden
                            className="size-3 motion-safe:animate-[kb-check-pop_180ms_var(--kb-ease-out)]"
                          />
                          <span className="sr-only">已保存</span>
                        </span>
                      )}
                      {titleStatus === 'error' && (
                        <>
                          <span aria-hidden>·</span>
                          <span role="status" aria-label="标题保存状态" className="text-[11.5px] text-kb-danger">
                            保存失败
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* AI 摘要 · 派生理解（暖底赤陶/苔绿微调容器） */}
                  <CaptureAiSummaryCard
                    detail={detail}
                    trashed={trashed}
                    expanded={enrichmentExpanded}
                    actionBusy={actionBusy}
                    onToggle={() => setEnrichmentExpanded(v => !v)}
                    onReEnrich={() => void handleReEnrich()}
                  />

                  {/* 原始快照正文 */}
                  <div className="border-t border-kb-line/70 pt-4">
                    <div className="mb-2.5 text-[11.5px] font-medium text-kb-fg-faint">
                      {detail.kind === 'link' ? '原始快照正文' : '原始内容'}
                    </div>
                    <CaptureDetailReader
                      embedded
                      detail={detail}
                      copyTitle={copy?.title ?? ''}
                      linkViewMode={linkViewMode}
                      onLinkViewModeChange={setLinkViewMode}
                      activeAssetIndex={activeAssetIndex}
                      onActiveAssetIndexChange={setActiveAssetIndex}
                      actionBusy={actionBusy}
                      onRefreshSnapshot={() => void handleRefreshSnapshot()}
                    />
                  </div>

                  {/* 标签 */}
                  <div className="border-t border-kb-line/70 pt-4">
                    <CaptureTagEditor
                      detail={detail}
                      trashed={trashed}
                      existingTags={existingTags}
                      newTagInput={newTagInput}
                      onNewTagInputChange={setNewTagInput}
                      tagBusy={tagBusy}
                      onAddTag={raw => void handleAddTag(raw)}
                      onRemoveTag={name => void handleRemoveTag(name)}
                    />
                  </div>

                  {/* 追记时间线 + 轻追记输入 */}
                  <div className="border-t border-kb-line/70 pt-4">
                    <CaptureEntryTimeline
                      detail={detail}
                      trashed={trashed}
                      entryBusy={entryBusy}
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
                    />
                    {!trashed && (
                      <div className="mt-3">
                        <CaptureEntryComposer
                          compact
                          entryInput={entryInput}
                          entryBusy={entryBusy}
                          onEntryInputChange={setEntryInput}
                          onAddEntry={() => void handleAddEntry()}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* 底栏动作行：✦ 整理 + 图标优先次级动作 */}
              <footer className="flex shrink-0 items-center gap-1.5 border-t border-kb-line/70 bg-kb-paper px-4 py-2.5">
                {!trashed ? (
                  <>
                    {agentHandler && (
                      <Tooltip content="用 Agent 整理" shortcut="⌘J">
                        <Button
                          size="sm"
                          variant="primary"
                          aria-label="问问 Agent"
                          aria-expanded={agentOpen}
                          aria-keyshortcuts="Meta+J Control+J"
                          onClick={() => agentHandler(detail)}
                        >
                          <Sparkles size={13} aria-hidden />
                          <span aria-hidden="true">整理</span>
                          <Kbd
                            aria-hidden="true"
                            className="border-kb-on-primary/20 bg-kb-on-primary/15 text-[10px] text-kb-on-primary"
                          >
                            ⌘J
                          </Kbd>
                        </Button>
                      </Tooltip>
                    )}

                    <Tooltip content={copiedMarkdown ? '已复制 Markdown' : '复制 Markdown'}>
                      <IconButton
                        size="sm"
                        label={copiedMarkdown ? '已复制 Markdown' : '复制 Markdown'}
                        onClick={() => void handleCopyMarkdown()}
                        icon={copiedMarkdown ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                      />
                    </Tooltip>

                    <Tooltip content="转为正式页面">
                      <IconButton
                        size="sm"
                        label="转为正式页面"
                        disabled={actionBusy}
                        onClick={() => void handlePromoteToDocument()}
                        icon={<FilePlus2 size={14} aria-hidden />}
                      />
                    </Tooltip>

                    <div className="ml-auto flex items-center gap-0.5">
                      <Tooltip content={detail.archived ? '取消归档' : '归档'}>
                        <IconButton
                          size="sm"
                          label={detail.archived ? '取消归档' : '归档'}
                          disabled={actionBusy}
                          onClick={() => void toggleArchive()}
                          icon={
                            detail.archived ? (
                              <ArchiveRestore size={14} aria-hidden />
                            ) : (
                              <Archive size={14} aria-hidden />
                            )
                          }
                        />
                      </Tooltip>
                      <Tooltip content="移入回收站">
                        <IconButton
                          size="sm"
                          label="移入回收站"
                          disabled={actionBusy}
                          onClick={() => void handleTrash()}
                          className="hover:text-kb-danger"
                          icon={<Trash2 size={14} aria-hidden />}
                        />
                      </Tooltip>
                    </div>
                  </>
                ) : (
                  <>
                    <Button size="sm" variant="secondary" disabled={actionBusy} onClick={() => void handleRestore()}>
                      <ArchiveRestore size={14} aria-hidden />
                      <span>恢复</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={actionBusy}
                      onClick={() => setConfirmPermanentDelete(true)}
                      className="ml-auto"
                    >
                      <Trash2 size={14} aria-hidden />
                      <span>永久删除</span>
                    </Button>
                  </>
                )}
              </footer>
            </>
          )}
        </TooltipProvider>
      </section>

      <CaptureDeleteConfirmDialog
        open={confirmPermanentDelete}
        busy={actionBusy}
        onOpenChange={setConfirmPermanentDelete}
        onConfirm={() => void handlePermanentDelete()}
      />
    </>
  );
}
