import { Button } from '@dontskb/ui/kit/button';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Check, ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import { InlineNotice } from '../../../ui/inline-notice';
import { useContentArrival } from '../../../ui/use-content-arrival';
import { type CaptureApi, type CaptureCard, type CaptureDetail, useCaptureApi } from '../capture-api';
import { captureKindLabels, formatCaptureShortTime } from '../listing/capture-copy';
import { CaptureDetailPending, CaptureDetailReader } from './capture-detail-reader';
import {
  CaptureAiSummaryCard,
  CaptureDeleteConfirmDialog,
  CaptureEntryComposer,
  CaptureEntryTimeline,
  CaptureInlineTitleField,
  CaptureTagEditor,
} from './capture-detail-sections';
import { CaptureSplitPaneFooter, CaptureSplitPaneHeader } from './capture-split-pane-bars';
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
    selectedCard,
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
  const readingSurface = useContentArrival(detail ? JSON.stringify([detail.id, showAgentView]) : null);
  const statusToneClass = !detail
    ? detailQuery.isError
      ? 'bg-kb-danger'
      : 'bg-kb-fg-faint'
    : detail.snapshot?.status === 'pending' || detail?.enrichment?.status === 'pending'
      ? 'bg-kb-warning'
      : detail?.snapshot?.status === 'failed'
        ? 'bg-kb-danger'
        : 'bg-kb-success';

  const statusText = detail
    ? `${captureKindLabels[detail.kind]} · ${
        detail.kind === 'link'
          ? detail.snapshot?.hasReadableContent
            ? '站内可读'
            : detail.snapshot?.status === 'pending'
              ? '抓取快照中'
              : '书签'
          : '原始记录'
      }`
    : detailQuery.isError
      ? '读取失败'
      : '收集详情';

  return (
    <>
      <section
        aria-label="收集卡片阅读与整理"
        data-capture-split-pane
        className="flex h-full min-w-0 flex-1 flex-col bg-transparent text-kb-ink"
      >
        <TooltipProvider delayDuration={300}>
          <CaptureSplitPaneHeader
            showAgentView={showAgentView}
            detail={detail}
            trashed={trashed}
            statusToneClass={statusToneClass}
            statusText={statusText}
            itemsLength={items.length}
            currentIndex={currentIndex}
            prevItem={prevItem}
            nextItem={nextItem}
            hasSelectId={Boolean(onSelectId)}
            actionBusy={actionBusy}
            copiedMarkdown={copiedMarkdown}
            onSelectId={requestSelectId}
            onToggleAgent={agentHandler}
            onTogglePin={() => void togglePin()}
            onExpandDialog={onExpandDialog}
            onPromoteToDocument={() => void handlePromoteToDocument()}
            onRefreshSnapshot={() => void handleRefreshSnapshot()}
            onReEnrich={() => void handleReEnrich()}
            onCopyMarkdown={() => void handleCopyMarkdown()}
            onTrash={() => void handleTrash()}
            onRestore={() => void handleRestore()}
            onRequestPermanentDelete={() => setConfirmPermanentDelete(true)}
            onClose={requestClose}
          />

          {actionError && (
            <div className="shrink-0 border-b-[0.5px] border-kb-hairline px-4 py-2">
              <InlineNotice tone="error">{actionError}</InlineNotice>
            </div>
          )}

          {showAgentView && (
            <div ref={readingSurface} className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent">
              {agentPanel}
            </div>
          )}

          <div
            hidden={showAgentView}
            aria-hidden={showAgentView || undefined}
            inert={showAgentView}
            className={showAgentView ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}
          >
            {detailQuery.isPending ? (
              <CaptureDetailPending card={selectedCard} />
            ) : detailQuery.isError || !detail ? (
              <div className="flex flex-1 items-center justify-center bg-transparent p-5">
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
                <div
                  ref={showAgentView ? undefined : readingSurface}
                  data-capture-reader
                  className="relative flex-1 overflow-y-auto bg-transparent px-5 py-5"
                >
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

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1.5 text-[12px] text-kb-ink-2">
                        {detail.kind !== 'link' && detail.sourceUrl && (
                          <>
                            <a
                              href={detail.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              referrerPolicy="no-referrer"
                              className="inline-flex max-w-[220px] items-center gap-1 truncate text-kb-ink-2 hover:text-kb-amber"
                            >
                              <span className="truncate">{hostname || detail.sourceUrl}</span>
                              <ExternalLink size={11} className="shrink-0" aria-hidden />
                            </a>
                            <span aria-hidden>·</span>
                          </>
                        )}
                        <span className="kb-tabular text-[11.5px] text-kb-ink-3">
                          {formatCaptureShortTime(detail.createdAt)}
                        </span>
                        {titleStatus === 'saving' && (
                          <span
                            role="status"
                            aria-label="标题保存状态"
                            title="正在保存标题…"
                            className="inline-flex items-center text-kb-fg-faint"
                          >
                            <Spinner />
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

                    <CaptureAiSummaryCard
                      detail={detail}
                      trashed={trashed}
                      expanded={enrichmentExpanded}
                      actionBusy={actionBusy}
                      onToggle={() => setEnrichmentExpanded(v => !v)}
                      onReEnrich={() => void handleReEnrich()}
                    />

                    {/* 标签 */}
                    <div className="border-t-[0.5px] border-kb-hairline pt-4">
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
                    <div className="border-t-[0.5px] border-kb-hairline pt-4">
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

                <CaptureSplitPaneFooter
                  detail={detail}
                  trashed={trashed}
                  agentOpen={agentOpen}
                  actionBusy={actionBusy}
                  copiedMarkdown={copiedMarkdown}
                  agentHandler={agentHandler}
                  onCopyMarkdown={() => void handleCopyMarkdown()}
                  onPromoteToDocument={() => void handlePromoteToDocument()}
                  onToggleArchive={() => void toggleArchive()}
                  onTrash={() => void handleTrash()}
                  onRestore={() => void handleRestore()}
                  onRequestPermanentDelete={() => setConfirmPermanentDelete(true)}
                />
              </>
            )}
          </div>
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
