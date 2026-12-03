import { Spinner } from '@dontskb/ui/kit/spinner';
import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { ToastNotice } from '../../ui/toast-notice';
import type { AssetApi } from '../assets/asset-api';
import { PublishAction } from '../blog/publish-dialog';
import { DocumentEditor } from '../editor/document-editor';
import { createInternalLinkItems } from '../editor/menus/internal-link-items';
import type { WorkspaceExportApi } from '../exports/export-api';
import type { WorkspaceImportApi } from '../imports/import-api';
import { useRecordDocumentVisit } from '../navigation/use-document-navigation';
import { useAgentDocumentWrite } from '../personal-agent/approval/use-agent-document-write';
import type { DocumentSearchApi } from '../search/use-document-search';
import { CurrentDocumentTrashAction } from '../trash/current-document-trash-action';
import { createTrashApi, type TrashApi } from '../trash/trash-api';
import { containModalFocus } from '../workspace/modal-focus';
import type { ContextTab } from '../workspace/panels/context-panel';
import type { DocumentTreeItem } from '../workspace/tree/document-tree';
import { documentTreeQueryKey, useDocumentTree } from '../workspace/tree/use-document-tree';
import { DocumentWorkspaceHost, WorkspaceContent } from '../workspace/workspace-content';
import { ConflictDialog } from './editing/conflict-dialog';
import type { DocumentDepartureGuard } from './editing/document-departure';
import { useDocumentMutationPending } from './editing/document-mutations';
import { type DraftRepository, DraftStore } from './editing/draft-store';
import { RecoveryComparison } from './editing/recovery-comparison';
import { useDocumentEditingSession } from './editing/use-document-editing-session';
import { type DocumentVersionApi, useDocumentVersionApi } from './history/use-document-versions';
import { VersionHistory } from './history/version-history';
import { useBacklinks } from './references/use-backlinks';
import type { DocumentTagsApi } from './tags/use-document-tags';
import {
  type DocumentApi,
  DocumentNotFoundError,
  type DocumentSnapshot,
  useDocument,
  useDocumentApi,
} from './use-document';

const defaultDraftStore = new DraftStore();

interface DocumentPageProps {
  documentId: string;
  api?: DocumentApi | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  drafts?: DraftRepository | undefined;
  saveDelayMs?: number | undefined;
  onOpenDocument?: ((documentId: string, blockId?: string) => void) | undefined;
  onCreatePage?: ((parentId: string | null) => void) | undefined;
  createPageBusy?: boolean | undefined;
  createPageError?: string | null | undefined;
  targetBlockId?: string | undefined;
  blockNavigationToken?: string | undefined;
  searchQuery?: string | undefined;
  onSearchQueryChange?: ((query: string | undefined) => void) | undefined;
  searchApi?: DocumentSearchApi | undefined;
  assetApi?: AssetApi | undefined;
  onPendingUploadsChange?: ((pending: boolean) => void) | undefined;
  versionApi?: DocumentVersionApi | undefined;
  onDepartureGuardChange?: ((guard: DocumentDepartureGuard | undefined) => void) | undefined;
  exportApi?: WorkspaceExportApi | undefined;
  importApi?: WorkspaceImportApi | undefined;
  trashApi?: TrashApi | undefined;
  onTrashed?: (() => void) | undefined;
}

interface LoadedDocumentPageProps {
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

function RecoveryDialog({
  onRestore,
  onUseServer,
  busy,
  error,
  comparison,
}: {
  comparison: ReactNode;
  onRestore: () => void;
  onUseServer: () => void;
  busy: boolean;
  error: string | undefined;
}) {
  return (
    <Dialog open>
      <DialogContent
        onEscapeKeyDown={event => event.preventDefault()}
        onPointerDownOutside={event => event.preventDefault()}
        className="document-dialog max-w-lg max-h-[88dvh] rounded-kb-dialog border-0 bg-kb-surface shadow-kb-overlay max-sm:p-5 [&>[data-slot=dialog-close]]:hidden"
        role="dialog"
        aria-modal="true"
        onKeyDown={containModalFocus}
      >
        <div className="document-dialog-kicker text-xs font-medium text-kb-fg-faint">未确认的本地修改</div>
        <DialogTitle className="mt-2 mb-3 font-kb-serif text-xl font-semibold tracking-tight">发现本地草稿</DialogTitle>
        <DialogDescription className="my-3 text-sm leading-7 text-kb-fg-muted">
          继续编辑会载入本机草稿，随后按保存状态同步；使用服务器版本会放弃这份本机草稿。
        </DialogDescription>
        {comparison}
        {error === undefined ? null : (
          <p className="my-3 text-sm leading-6 text-kb-danger" role="alert">
            {error}
          </p>
        )}
        <div className="document-dialog-actions mt-6 flex flex-wrap justify-end gap-2 border-t border-kb-line/55 pt-4">
          <Button variant="primary" type="button" disabled={busy} onClick={onRestore} autoFocus>
            继续编辑本机草稿
          </Button>
          <Button type="button" disabled={busy} onClick={onUseServer}>
            放弃本机草稿，使用服务器版本
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function LoadedDocumentPage({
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
    <>
      {recoveryDrafts.length > 1 && recoveryDraft !== null ? (
        <label className="mt-3 grid gap-1.5 text-xs font-medium text-kb-fg-muted">
          待恢复的编辑会话
          <select
            aria-label="待恢复的编辑会话"
            className="h-9 w-full rounded-kb-control border border-kb-control bg-kb-paper px-3 font-kb-ui text-sm text-kb-fg transition-colors hover:border-kb-line-strong focus-visible:border-kb-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring/35"
            value={recoveryDraft.draftRevision}
            onChange={event => selectRecoveryDraft(event.target.value)}
          >
            {recoveryDrafts.map(draft => (
              <option key={draft.draftRevision} value={draft.draftRevision}>
                {draft.title ?? title} · {new Date(draft.updatedAt).toLocaleString()} ·{' '}
                {draft.sessionId?.slice(0, 8) ?? '旧草稿'}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </>
  );

  let editor;
  if (regularRecoveryDraft !== null) {
    editor = <LoadingPlaceholder article hideTitle label="正在检查本地草稿…" />;
  } else if (draftCheckState === 'error') {
    editor = (
      <section
        className="document-local-error mt-4 grid justify-items-start gap-3 rounded-kb-card border-0 bg-kb-surface p-4 text-kb-fg-muted shadow-kb-card [&_p]:m-0"
        role="alert"
      >
        <p>
          {unsupportedDraftError === undefined
            ? '本地草稿不可用。你可以重试读取，或明确选择继续编辑服务器版本。'
            : `这份本地草稿使用了较新的内容版本（${unsupportedDraftError.contentSchemaVersion}），当前版本无法安全打开或编辑。草稿原始数据仍保留在本机；请升级 DontsKb 后重试。`}
        </p>
        <div className="document-dialog-actions mt-4 flex flex-wrap gap-2">
          <Button type="button" onClick={retryDraftRead}>
            重试读取草稿
          </Button>
          {unsupportedDraftError === undefined ? (
            <Button type="button" onClick={continueWithServer}>
              继续编辑
            </Button>
          ) : null}
        </div>
      </section>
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
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-kb-card border border-kb-danger/25 bg-kb-danger-tint px-4 py-3 text-sm text-kb-danger"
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
        {saveState.status !== 'storage-error' ? null : (
          <div
            className="document-local-error mt-4 grid justify-items-start gap-3 rounded-kb-card border-0 bg-kb-surface p-4 text-kb-fg-muted shadow-kb-card [&_p]:m-0"
            role="alert"
          >
            <p>本地草稿保存失败。这次修改仍保留在当前页面中。</p>
            <Button type="button" onClick={() => void retryDraftStorage()}>
              重试保存草稿
            </Button>
          </div>
        )}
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
        saveStatusDescription={
          hasConflict
            ? '服务器上有更新版本，请选择如何保留修改。'
            : saveState.status === 'storage-error'
              ? '本地草稿保存失败，修改仍在当前页面中，请重试后再离开。'
              : saveState.status === 'offline'
                ? hasUnprotectedChanges
                  ? '修改尚未完整保存，请保持页面打开并重试。'
                  : '修改已保存在本机，暂未同步到服务器。请检查网络后重试。'
                : saveState.status === 'saved'
                  ? '修改已保存到服务器。'
                  : '正在保存修改…'
        }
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

function DocumentPageEntry({
  documentId,
  api: providedApi,
  tagsApi,
  drafts = defaultDraftStore,
  saveDelayMs = 800,
  onOpenDocument,
  onCreatePage,
  createPageBusy = false,
  createPageError,
  targetBlockId,
  blockNavigationToken,
  searchQuery,
  onSearchQueryChange,
  searchApi,
  assetApi,
  onPendingUploadsChange,
  versionApi: providedVersionApi,
  onDepartureGuardChange,
  exportApi,
  importApi,
  trashApi: providedTrashApi,
  onTrashed,
}: DocumentPageProps) {
  const apiClient = useBackendClient();
  const defaultTrashApi = useMemo(() => createTrashApi(apiClient), [apiClient]);
  const trashApi = providedTrashApi ?? defaultTrashApi;
  const api = useDocumentApi(providedApi);
  const versionApi = useDocumentVersionApi(providedVersionApi);
  const mutationPending = useDocumentMutationPending(documentId);
  const [activeContextTab, setActiveContextTab] = useState<ContextTab>('References');
  const controllerMounted = useRef(false);
  const onControllerMounted = useCallback(() => {
    controllerMounted.current = true;
    return () => {
      controllerMounted.current = false;
    };
  }, []);
  const documentQuery = useDocument(documentId, api);
  // Subscribe to the same metadata as the tree and breadcrumbs: it may arrive
  // before the requested document body, including on a direct route load.
  const treeQuery = useQuery<readonly DocumentTreeItem[]>({
    queryKey: documentTreeQueryKey,
    queryFn: () => api.listDocumentTree(),
    staleTime: 30_000,
  });
  const targetPage = treeQuery.data?.find(item => item.id === documentId);
  const pendingTitle = documentQuery.data?.title ?? targetPage?.title ?? '正在打开页面';
  const reload = useCallback(async () => {
    const result = await documentQuery.refetch();
    if (!result.isSuccess || result.isError || result.data === undefined) {
      throw result.error ?? new Error('The document could not be reloaded.');
    }
    return result.data;
  }, [documentQuery]);

  if (documentQuery.isPending || (mutationPending && !controllerMounted.current)) {
    return (
      <WorkspaceContent
        api={api}
        currentDocumentId={documentId}
        documentTitle={pendingTitle}
        workspaceId={documentQuery.data?.ownerId ?? targetPage?.ownerId}
        tagsApi={tagsApi}
        documentEditingDisabled
        onCreatePage={onCreatePage}
        createPageBusy={createPageBusy}
        createPageError={createPageError}
        editor={<LoadingPlaceholder article hideTitle label="正在加载文档…" />}
        documentLoading
        saveStatus="saved"
        searchQuery={searchQuery}
        onSearchQueryChange={onSearchQueryChange}
        searchApi={searchApi}
        onOpenDocument={onOpenDocument}
        activeContextTab={activeContextTab}
        onActiveContextTabChange={setActiveContextTab}
        exportApi={exportApi}
        exportDisabledReason="文档仍在加载，暂时无法导出。"
        importApi={importApi}
        trashApi={trashApi}
      />
    );
  }
  if (documentQuery.error instanceof DocumentNotFoundError || documentQuery.data === undefined) {
    return (
      <WorkspaceContent
        api={api}
        currentDocumentId={documentId}
        documentTitle="无法加载文档"
        onCreatePage={onCreatePage}
        createPageBusy={createPageBusy}
        createPageError={createPageError}
        editor={<p role="alert">无法加载此文档。</p>}
        saveStatus="offline"
        searchQuery={searchQuery}
        onSearchQueryChange={onSearchQueryChange}
        searchApi={searchApi}
        onOpenDocument={onOpenDocument}
        activeContextTab={activeContextTab}
        onActiveContextTabChange={setActiveContextTab}
        exportApi={exportApi}
        exportDisabledReason="无法确认当前文档内容，请先重新加载文档。"
        importApi={importApi}
        trashApi={trashApi}
      />
    );
  }

  return (
    <LoadedDocumentPage
      key={documentId}
      onControllerMounted={onControllerMounted}
      document={documentQuery.data}
      api={api}
      tagsApi={tagsApi}
      drafts={drafts}
      saveDelayMs={saveDelayMs}
      reload={reload}
      onOpenDocument={onOpenDocument}
      onCreatePage={onCreatePage}
      createPageBusy={createPageBusy}
      createPageError={createPageError}
      targetBlockId={targetBlockId}
      blockNavigationToken={blockNavigationToken}
      searchQuery={searchQuery}
      onSearchQueryChange={onSearchQueryChange}
      searchApi={searchApi}
      assetApi={assetApi}
      onPendingUploadsChange={onPendingUploadsChange}
      versionApi={versionApi}
      activeContextTab={activeContextTab}
      onActiveContextTabChange={setActiveContextTab}
      onDepartureGuardChange={onDepartureGuardChange}
      exportApi={exportApi}
      importApi={importApi}
      trashApi={trashApi}
      onTrashed={onTrashed}
    />
  );
}

export function DocumentPage(props: DocumentPageProps) {
  // A returning route must check pending mutations again; an old mounted-page
  // exemption must never leak to a later visit to the same document.
  return (
    <DocumentWorkspaceHost>
      <DocumentPageEntry key={props.documentId} {...props} />
    </DocumentWorkspaceHost>
  );
}
