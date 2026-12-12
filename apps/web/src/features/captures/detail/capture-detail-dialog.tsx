import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Dialog, DialogContent, type DialogOrigin, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { type ReactNode, useState } from 'react';
import { InlineNotice } from '../../../ui/inline-notice';
import { type CaptureApi, type CaptureCard, type CaptureDetail, useCaptureApi } from '../capture-api';
import { CaptureDetailHeader } from './capture-detail-header';
import { CaptureDetailPending, CaptureDetailReader } from './capture-detail-reader';
import { CaptureActionStatus, CaptureDeleteConfirmDialog, CaptureInlineTitleField } from './capture-detail-sections';
import { CaptureDetailTimeline } from './capture-detail-timeline';
import { useCaptureDetailController } from './use-capture-detail-controller';
import { useCaptureTurn } from './use-capture-motion';

export function CaptureDetailDialog({
  api: override,
  captureId,
  origin,
  restoreFocus,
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
  origin?: DialogOrigin | undefined;
  restoreFocus?: () => void;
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
  const open = captureId !== null;
  const [lastCaptureId, setLastCaptureId] = useState(captureId);
  if (captureId && captureId !== lastCaptureId) setLastCaptureId(captureId);
  const controller = useCaptureDetailController({
    api,
    captureId: captureId ?? lastCaptureId,
    paused: !open,
    items,
    agentOpen,
    onClose,
    onSelectId,
    onAskAgent,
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
    narrowAgentTab,
    setNarrowAgentTab,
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
    promoting,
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

  const showAgentPane = Boolean(agentOpen && agentPanel);
  const hideDetailOnNarrowAgent = showAgentPane && narrowAgentTab === 'agent';
  const readingSurface = useCaptureTurn(captureId, currentIndex, !!detail, hideDetailOnNarrowAgent);

  if (!lastCaptureId) return null;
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
          inert={!open}
          aria-hidden={!open || undefined}
          sharedOrigin={origin}
          onCloseAutoFocus={event => {
            event.preventDefault();
            setLastCaptureId(null);
            restoreFocus?.();
          }}
          showCloseButton={false}
          aria-describedby={undefined}
          onEscapeKeyDown={event => {
            if (isImeComposing(event) || confirmPermanentDelete || document.querySelector('[role="menu"]')) {
              event.preventDefault();
            }
          }}
          className={`kb-reading-sheet flex h-[min(88vh,840px)] flex-col overflow-hidden rounded-kb-hero-panel border-0 p-0 max-md:inset-0 max-md:h-dvh max-md:max-h-dvh max-md:w-full max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none max-md:[--kb-destination-radius:0px] max-md:pt-[env(safe-area-inset-top)] max-md:pb-[env(safe-area-inset-bottom)] ${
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

          <CaptureActionStatus error={actionError} promoting={promoting} />

          {showAgentPane && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b-[0.5px] border-kb-hairline bg-transparent px-3 py-1.5 lg:hidden">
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
            <CaptureDetailPending card={selectedCard} />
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
              ref={readingSurface}
              data-capture-reader
              className={cn(
                'relative',
                showAgentPane
                  ? hideDetailOnNarrowAgent
                    ? 'flex min-h-0 flex-1 flex-col overflow-hidden lg:grid lg:grid-cols-[minmax(0,1.25fr)_minmax(290px,0.9fr)_minmax(320px,380px)]'
                    : 'flex min-h-0 flex-1 flex-col overflow-y-auto md:grid md:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)] md:overflow-hidden lg:grid-cols-[minmax(0,1.25fr)_minmax(290px,0.9fr)_minmax(320px,380px)]'
                  : 'flex min-h-0 flex-1 flex-col overflow-y-auto md:grid md:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)] md:overflow-hidden',
              )}
            >
              <CaptureDetailReader
                detail={detail}
                copyTitle={copy?.title ?? ''}
                linkTitle={
                  detail.kind === 'link' && (
                    <CaptureInlineTitleField
                      readOnly={promoting}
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
                      prominent
                    />
                  )
                }
                linkViewMode={linkViewMode}
                onLinkViewModeChange={setLinkViewMode}
                activeAssetIndex={activeAssetIndex}
                onActiveAssetIndexChange={setActiveAssetIndex}
                actionBusy={actionBusy}
                onRefreshSnapshot={() => void handleRefreshSnapshot()}
                className={hideDetailOnNarrowAgent ? 'max-lg:hidden' : undefined}
              />

              <CaptureDetailTimeline
                promoting={promoting}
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
                  className={`flex min-h-0 flex-col overflow-hidden border-kb-hairline bg-transparent lg:border-l-[0.5px] ${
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

      <CaptureDeleteConfirmDialog
        open={confirmPermanentDelete}
        busy={actionBusy}
        onOpenChange={setConfirmPermanentDelete}
        onConfirm={() => void handlePermanentDelete()}
      />
    </>
  );
}
