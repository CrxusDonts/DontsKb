import { Button } from '@dontskb/ui/kit/button';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { ToastNotice } from '../../ui/toast-notice';
import type { AssetApi } from '../assets/asset-api';
import { PublishAction } from '../blog/publish-dialog';
import { ShareAction } from '../blog/share-dialog';
import { DocumentEditor } from '../editor/document-editor';
import { createInternalLinkItems } from '../editor/menus/internal-link-items';
import type { WorkspaceExportApi } from '../exports/export-api';
import type { WorkspaceImportApi } from '../imports/import-api';
import { useRecordDocumentVisit } from '../navigation/use-document-navigation';
import { useAgentDocumentWrite } from '../personal-agent/approval/use-agent-document-write';
import type { DocumentSearchApi } from '../search/use-document-search';
import { CurrentDocumentTrashAction } from '../trash/current-document-trash-action';
import type { TrashApi } from '../trash/trash-api';
import type { ContextTab } from '../workspace/panels/context-panel';
import { useDocumentTree } from '../workspace/tree/use-document-tree';
import { WorkspaceContent } from '../workspace/workspace-content';
import {
  DocumentLocalDraftError,
  DocumentRecoverySessionSelect,
  RecoveryDialog,
  resolveDocumentSaveDescription,
} from './document-recovery-dialogs';
import { ConflictDialog } from './editing/conflict-dialog';
import type { DocumentDepartureGuard } from './editing/document-departure';
import type { DraftRepository } from './editing/draft-store';
import { RecoveryComparison } from './editing/recovery-comparison';
import { useDocumentEditingSession } from './editing/use-document-editing-session';
import type { DocumentVersionApi } from './history/use-document-versions';
import { VersionHistory } from './history/version-history';
import { useBacklinks } from './references/use-backlinks';
import type { DocumentTagsApi } from './tags/use-document-tags';
import type { DocumentApi, DocumentSnapshot } from './use-document';

export interface LoadedDocumentPageProps {
  onControllerMounted: () => () => void;
  document: DocumentSnapshot;
  api: DocumentApi;
  tagsApi?: DocumentTagsApi | undefined;
  drafts: DraftRepository;
  saveDelayMs: number;
  reload: () => Promise<DocumentSnapshot>;
  onOpenDocument?: ((documentId: string, blockId?: string) => void) | undefined;
  onCreatePage?: ((parentId: string | null) => void) | undefined;
  createPageBusy: boolean;
  createPageError?: string | null | undefined;
  targetBlockId?: string | undefined;
  blockNavigationToken?: string | undefined;
  searchQuery?: string | undefined;
  onSearchQueryChange?: ((query: string | undefined) => void) | undefined;
  searchApi?: DocumentSearchApi | undefined;
  assetApi?: AssetApi | undefined;
  onPendingUploadsChange?: ((pending: boolean) => void) | undefined;
  versionApi: DocumentVersionApi;
  activeContextTab: ContextTab;
  onActiveContextTabChange: (tab: ContextTab) => void;
  onDepartureGuardChange?: ((guard: DocumentDepartureGuard | undefined) => void) | undefined;
  exportApi?: WorkspaceExportApi | undefined;
  importApi?: WorkspaceImportApi | undefined;
  trashApi: TrashApi;
  onTrashed?: (() => void) | undefined;
}

export function LoadedDocumentPage({
  onControllerMounted,
  document,
  api,
  tagsApi,
  drafts,
  saveDelayMs,
  reload,
  onOpenDocument,
  onCreatePage,
  createPageBusy,
  createPageError,
  targetBlockId,
  blockNavigationToken,
  searchQuery,
  onSearchQueryChange,
  searchApi,
  assetApi,
  onPendingUploadsChange,
  versionApi,
  activeContextTab,
  onActiveContextTabChange,
  onDepartureGuardChange,
  exportApi,
  importApi,
  trashApi,
  onTrashed,
}: LoadedDocumentPageProps) {
  useLayoutEffect(onControllerMounted, [onControllerMounted]);
  useRecordDocumentVisit(document.id);
  const documentTree = useDocumentTree(api, document.ownerId);
  const internalLinkItems = useMemo(() => createInternalLinkItems(documentTree.items), [documentTree.items]);
  const backlinks = useBacklinks(document.id, api);
  const externalWrite = useAgentDocumentWrite(document.id);
  const {
    content,
    title,
    draftCheckState,
    regularRecoveryDraft,
    recoveryDraft,
    recoveryDrafts,
    selectRecoveryDraft,
    revisionConflictDraft,
    unsupportedDraftError,
    editingDisabled,
    hasPendingUploads,
    conflictBusy,
    conflictActionError,
    hasConflict,
    conflictOpen,
    saveState,
    edit,
    rename,
    updateCompositionState,
    restoreHistory,
    restoreDraft,
    comparisonLocalDraft,
    comparisonServerSnapshot,
    comparisonLoading,
    comparisonError,
    acceptServer,
    keepConflictCopy,
    moveDocument,
    checkpointDocument,
    guardDeparture,
    beforeExport,
    beforePublish,
    beforeTrash,
    beforeExternalWrite: beforeAgentApply,
    prepareAgentEdit,
    exportDisabledReason,
    retryDraftRead,
    continueWithServer,
    showConflict,
    dismissConflict,
    setPendingUploads,
    retryDraftStorage,
    retrySave,
    hasUnprotectedChanges,
    trashDocument,
    applicationReadError,
    retryExternalWrite,
  } = useDocumentEditingSession({ document, api, drafts, saveDelayMs, reload, versionApi, trashApi, externalWrite });
  const [missingBlockTarget, setMissingBlockTarget] = useState(false);
  const [preparingCreation, setPreparingCreation] = useState(false);
  const creationInProgress = useRef(false);
  const pendingOpen = useRef<{ departure: Promise<boolean> } | null>(null);
  const [openingPage, setOpeningPage] = useState<string | null>(null);
  useLayoutEffect(
    () => () => {
      pendingOpen.current = null;
    },
    [],
  );
  useLayoutEffect(() => {
    onDepartureGuardChange?.(guardDeparture);
    return () => onDepartureGuardChange?.(undefined);
  }, [guardDeparture, onDepartureGuardChange]);

  const openDocument = async (nextDocumentId: string, blockId?: string) => {
    // Outline/search jumps within this editor do not leave the document. Keep
    // them usable while autosave, uploads or checkpoint requests are pending.
    if (nextDocumentId === document.id && blockId !== undefined) {
      pendingOpen.current = null;
      setOpeningPage(null);
      return onOpenDocument?.(nextDocumentId, blockId);
    }
    const request = { departure: pendingOpen.current?.departure ?? guardDeparture() };
    pendingOpen.current = request;
    const target = documentTree.items.find(item => item.id === nextDocumentId);
    setOpeningPage(target?.title ? `正在打开「${target.title}」…` : '正在打开页面…');
    try {
      if ((await request.departure) && pendingOpen.current === request)
        return onOpenDocument?.(nextDocumentId, blockId);
    } finally {
      if (pendingOpen.current === request) {
        pendingOpen.current = null;
        setOpeningPage(null);
      }
    }
  };

  const createPage = async (parentId: string | null) => {
    if (creationInProgress.current || createPageBusy) return;
    creationInProgress.current = true;
    setPreparingCreation(true);
    try {
      if (await guardDeparture()) onCreatePage?.(parentId);
    } finally {
      creationInProgress.current = false;
      setPreparingCreation(false);
    }
  };

  const recoverySelection = (
    <DocumentRecoverySessionSelect
      recoveryDrafts={recoveryDrafts}
      recoveryDraft={recoveryDraft}
      fallbackTitle={title}
      onSelect={selectRecoveryDraft}
    />
  );

  let editor;
  if (regularRecoveryDraft !== null) {
    editor = <LoadingPlaceholder article hideTitle label="正在检查本地草稿…" />;
  } else if (draftCheckState === 'error') {
    editor = (
      <DocumentLocalDraftError
        unsupportedDraftError={unsupportedDraftError}
        onRetryDraftRead={retryDraftRead}
        onContinueWithServer={continueWithServer}
      />
    );
  } else {
    editor = (
      <>
        {recoveryDraft === null && recoveryDrafts.length > 0 && saveState.status === 'saved' ? (
          <Button size="sm" variant="secondary" type="button" className="mb-3" onClick={retryDraftRead}>
            查看其他本机草稿（{recoveryDrafts.length}）
          </Button>
        ) : null}
        {applicationReadError ? (
          <p
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-kb-tile border-[0.5px] border-kb-danger/25 bg-kb-danger-tint px-4 py-3 text-sm text-kb-danger"
          >
            <span>助手修改已应用，暂时无法读取最新文章。</span>
            <Button size="sm" variant="secondary" type="button" onClick={retryExternalWrite}>
              重试读取修改结果
            </Button>
          </p>
        ) : null}
        <DocumentEditor
          documentId={document.id}
          workspaceId={document.ownerId}
          content={content}
          onChange={edit}
          editable={!editingDisabled && !preparingCreation && !createPageBusy && externalWrite?.status !== 'pending'}
          onCompositionChange={updateCompositionState}
          internalLinkItems={internalLinkItems}
          onOpenInternalLink={(documentId, blockId) => void openDocument(documentId, blockId)}
          targetBlockId={targetBlockId}
          blockNavigationToken={blockNavigationToken}
          onBlockTargetMissing={setMissingBlockTarget}
          assetApi={assetApi}
          onPendingUploadsChange={pending => {
            setPendingUploads(pending);
            onPendingUploadsChange?.(pending);
          }}
        />
        {draftCheckState === 'checking' ? (
          <span className="sr-only" role="status">
            正在检查本地草稿…
          </span>
        ) : null}
        {!missingBlockTarget ? null : (
          <p className="block-target-notice mt-3 mb-0 text-[13px] text-kb-fg-muted" role="status">
            目标块已不存在
          </p>
        )}
        {saveState.status === 'storage-error' || saveState.cleanupDraftRevision ? (
          <div
            className="document-local-error mt-4 grid justify-items-start gap-3 rounded-kb-tile kb-glass-panel p-4 text-kb-ink-2 [&_p]:m-0"
            role="alert"
          >
            <p>
              {saveState.cleanupDraftRevision
                ? '修改已保存到服务器，本地草稿清理失败。'
                : '本地草稿保存失败。这次修改仍保留在当前页面中。'}
            </p>
            <Button type="button" onClick={() => void retryDraftStorage()}>
              {saveState.cleanupDraftRevision ? '重试清理草稿' : '重试保存草稿'}
            </Button>
          </div>
        ) : null}
      </>
    );
  }

  return (
    <>
      {openingPage && (
        <ToastNotice>
          <Spinner className="me-1.5 align-middle" />
          {openingPage}
        </ToastNotice>
      )}
      <WorkspaceContent
        editor={editor}
        api={api}
        workspaceId={document.ownerId}
        currentDocumentId={document.id}
        documentPreparing={draftCheckState === 'checking'}
        documentRevision={saveState.revision}
        onOpenDocument={openDocument}
        beforeWorkspaceNavigation={guardDeparture}
        onMoveDocument={moveDocument}
        documentTitle={title}
        saveStatus={hasConflict ? 'conflict' : saveState.status}
        onSaveStatusClick={
          hasConflict
            ? showConflict
            : saveState.status === 'storage-error'
              ? () => void retryDraftStorage()
              : saveState.status === 'offline'
                ? () => void retrySave()
                : undefined
        }
        saveStatusDescription={resolveDocumentSaveDescription({
          hasConflict,
          status: saveState.status,
          hasUnprotectedChanges,
        })}
        onCreatePage={onCreatePage === undefined ? undefined : createPage}
        createPageBusy={createPageBusy || preparingCreation}
        createPageError={createPageError}
        onDocumentTitleChange={rename}
        onDocumentTitleCompositionChange={updateCompositionState}
        backlinks={backlinks}
        referenceTargets={documentTree}
        tagsApi={tagsApi}
        searchQuery={searchQuery}
        onSearchQueryChange={onSearchQueryChange}
        searchApi={searchApi}
        documentContent={content}
        documentEditingDisabled={
          editingDisabled || preparingCreation || createPageBusy || externalWrite?.status === 'pending'
        }
        history={
          <VersionHistory
            documentId={document.id}
            currentSnapshot={{ title, content }}
            api={versionApi}
            onCheckpoint={async () => {
              await checkpointDocument();
            }}
            onRestore={restoreHistory}
            restoreDisabledReason={
              externalWrite?.status === 'pending'
                ? '文章修改结果尚待核实，请完成后再操作。'
                : unsupportedDraftError === undefined
                  ? hasPendingUploads
                    ? '请先完成或移除正在上传的文件。'
                    : undefined
                  : '请先升级 DontsKb 并恢复较新版本的本地草稿。'
            }
          />
        }
        activeContextTab={activeContextTab}
        onActiveContextTabChange={onActiveContextTabChange}
        exportApi={exportApi}
        beforeExport={beforeExport}
        beforeAgentApply={beforeAgentApply}
        beforeAgentEdit={() => prepareAgentEdit({ title, content })}
        exportDisabledReason={exportDisabledReason}
        importApi={importApi}
        trashApi={trashApi}
        currentPageAction={
          <>
            <ShareAction
              documentId={document.id}
              title={title}
              beforeShare={beforePublish}
              disabledReason={exportDisabledReason}
            />
            <PublishAction
              documentId={document.id}
              title={title}
              content={content}
              beforePublish={beforePublish}
              disabledReason={exportDisabledReason}
            />
            <CurrentDocumentTrashAction
              inline
              title={title}
              beforeTrash={beforeTrash}
              trash={async () => {
                await trashDocument();
                onTrashed?.();
              }}
            />
          </>
        }
      />
      {regularRecoveryDraft === null ? null : (
        <RecoveryDialog
          busy={conflictBusy}
          error={conflictActionError}
          comparison={
            <>
              {recoverySelection}
              <RecoveryComparison
                local={{ ...regularRecoveryDraft, title: regularRecoveryDraft.title ?? title }}
                server={document}
              />
            </>
          }
          onRestore={restoreDraft}
          onUseServer={() => void acceptServer()}
        />
      )}
      {!conflictOpen ? null : (
        <ConflictDialog
          busy={conflictBusy}
          error={conflictActionError}
          title={revisionConflictDraft === null ? undefined : '草稿版本冲突'}
          message={
            revisionConflictDraft === null
              ? undefined
              : '这份草稿基于另一个服务器版本。另存会把本机修改保存为新页面，原页面保留服务器内容；使用服务器版本会放弃这份草稿。'
          }
          comparison={
            <>
              {recoverySelection}
              <RecoveryComparison
                local={
                  comparisonLocalDraft === null
                    ? null
                    : { ...comparisonLocalDraft, title: comparisonLocalDraft.title ?? title }
                }
                server={comparisonServerSnapshot}
                loading={comparisonLoading}
                error={comparisonError}
              />
            </>
          }
          onKeepCopy={() =>
            void keepConflictCopy(async copyId => {
              if (!(await guardDeparture())) throw new Error('尚未离开原页面');
              await onOpenDocument?.(copyId);
            })
          }
          onUseServer={() => void acceptServer()}
          onLater={dismissConflict}
        />
      )}
    </>
  );
}
