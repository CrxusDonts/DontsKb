import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { Button } from '../../ui/button';
import { DialogSurface } from '../../ui/dialog';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { affectedDocumentIds } from '../agent/agent-application-policy';
import { applicationIsPending, useOptionalAgentSessionStore } from '../agent/agent-provider';
import type { AssetApi } from '../assets/asset-api';
import { PublishAction } from '../blog/publish-dialog';
import { startAgentSelectionCommand } from '../editor/agent-selection-command';
import { DocumentEditor } from '../editor/document-editor';
import { createInternalLinkItems } from '../editor/internal-link-items';
import type { WorkspaceExportApi } from '../exports/export-api';
import type { WorkspaceImportApi } from '../imports/import-api';
import { useRecordDocumentVisit } from '../navigation/use-document-navigation';
import { useAgentDocumentWrite } from '../personal-agent/use-agent-document-write';
import type { DocumentSearchApi } from '../search/use-document-search';
import { CurrentDocumentTrashAction } from '../trash/current-document-trash-action';
import { createTrashApi, type TrashApi } from '../trash/trash-api';
import type { ContextTab } from '../workspace/context-panel';
import type { DocumentTreeItem } from '../workspace/document-tree';
import { containModalFocus } from '../workspace/modal-focus';
import { documentTreeQueryKey, useDocumentTree } from '../workspace/use-document-tree';
import { DocumentWorkspaceHost, WorkspaceContent } from '../workspace/workspace-content';
import { ConflictDialog } from './conflict-dialog';
import type { DocumentDepartureGuard } from './document-departure';
import { useDocumentMutationPending } from './document-mutations';
import { type DraftRepository, DraftStore } from './draft-store';
import { RecoveryComparison } from './recovery-comparison';
import { useBacklinks } from './use-backlinks';
import {
  type DocumentApi,
  DocumentNotFoundError,
  type DocumentSnapshot,
  useDocument,
  useDocumentApi,
} from './use-document';
import { useDocumentEditingSession } from './use-document-editing-session';
import type { DocumentTagsApi } from './use-document-tags';
import { type DocumentVersionApi, useDocumentVersionApi } from './use-document-versions';
import { VersionHistory } from './version-history';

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
  initialViewMode?: ('browse' | 'edit') | undefined;
}

interface LoadedDocumentPageProps {
  onControllerMounted: () => () => void;
  initialViewMode: 'browse' | 'edit';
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
    <div className="document-dialog-backdrop fixed inset-0 z-[80] grid place-items-center bg-[var(--overlay-scrim)] p-4 backdrop-blur-[3px] max-sm:p-2">
      <DialogSurface
        className="document-dialog w-full max-w-lg max-h-[88dvh] overflow-y-auto rounded-2xl border border-solid border-subtle bg-raised p-6 text-foreground shadow-[var(--shadow-overlay)] max-sm:p-5"
        role="dialog"
        aria-modal="true"
        aria-labelledby="recovery-dialog-title"
        onKeyDown={containModalFocus}
      >
        <div className="document-dialog-kicker text-xs font-medium text-subtle">未确认的本地修改</div>
        <h2 id="recovery-dialog-title" className="mt-2 mb-3 text-xl font-semibold tracking-tight">
          发现本地草稿
        </h2>
        <p className="my-3 text-sm leading-7 text-muted">
          继续编辑会载入本机草稿，随后按保存状态同步；使用服务器版本会放弃这份本机草稿。
        </p>
        {comparison}
        {error === undefined ? null : (
          <p className="my-3 text-sm leading-6 text-danger" role="alert">
            {error}
          </p>
        )}
        <div className="document-dialog-actions mt-6 flex flex-wrap justify-end gap-2 border-t border-subtle pt-4">
          <Button variant="primary" type="button" disabled={busy} onClick={onRestore} autoFocus>
            继续编辑本机草稿
          </Button>
          <Button type="button" disabled={busy} onClick={onUseServer}>
            放弃本机草稿，使用服务器版本
          </Button>
        </div>
      </DialogSurface>
    </div>
  );
}

function LoadedDocumentPage({
  onControllerMounted,
  initialViewMode,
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
  const documentTree = useDocumentTree(api, document.ownerId ?? document.workspaceId);
  const internalLinkItems = useMemo(() => createInternalLinkItems(documentTree.items), [documentTree.items]);
  const backlinks = useBacklinks(document.id, api);
  const agentSession = useOptionalAgentSessionStore();
  const agentApplication =
    agentSession?.application && affectedDocumentIds(agentSession.application.proposal).includes(document.id)
      ? agentSession.application
      : null;
  const agentApplying = applicationIsPending(agentApplication) ? document.id : null;
  const personalWrite = useAgentDocumentWrite(document.id);
  const externalWrite = useMemo(
    () =>
      personalWrite ??
      (agentApplication
        ? {
            operationId: agentApplication.proposal.id,
            status: applicationIsPending(agentApplication)
              ? ('pending' as const)
              : agentApplication.proposal.status === 'applied'
                ? ('applied' as const)
                : ('finished' as const),
          }
        : null),
    [agentApplication, personalWrite],
  );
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
  const [viewMode, setViewMode] = useState<'browse' | 'edit'>(initialViewMode);
  const [editorComposing, setEditorComposing] = useState(false);
  const [agentSelectionError, setAgentSelectionError] = useState('');
  const viewModeLockedReason = hasPendingUploads
    ? '有文件正在上传，完成或移除后才能切换模式。'
    : editorComposing
      ? '正在输入文字，请结束输入后再切换模式。'
      : undefined;
  const handleCompositionChange = (composing: boolean) => {
    setEditorComposing(composing);
    updateCompositionState(composing);
  };
  const changeViewMode = (mode: 'browse' | 'edit') => {
    setViewMode(mode);
  };
  const [missingBlockTarget, setMissingBlockTarget] = useState(false);
  const [preparingCreation, setPreparingCreation] = useState(false);
  const creationInProgress = useRef(false);
  useLayoutEffect(() => {
    onDepartureGuardChange?.(guardDeparture);
    return () => onDepartureGuardChange?.(undefined);
  }, [guardDeparture, onDepartureGuardChange]);

  const openDocument = async (nextDocumentId: string, blockId?: string) => {
    // Outline/search jumps within this editor do not leave the document. Keep
    // them usable while autosave, uploads or checkpoint requests are pending.
    if (nextDocumentId === document.id && blockId !== undefined) {
      onOpenDocument?.(nextDocumentId, blockId);
      return;
    }
    if (await guardDeparture()) await onOpenDocument?.(nextDocumentId, blockId);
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
        <label>
          待恢复的编辑会话
          <select
            aria-label="待恢复的编辑会话"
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
    editor = <LoadingPlaceholder article label="正在检查本地草稿…" />;
  } else if (draftCheckState === 'error') {
    editor = (
      <section className="document-local-error" role="alert">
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
          <button type="button" onClick={retryDraftRead}>
            查看其他本机草稿（{recoveryDrafts.length}）
          </button>
        ) : null}
        {applicationReadError ? (
          <p role="alert">
            助手修改已应用，暂时无法读取最新文章。
            <Button type="button" onClick={retryExternalWrite}>
              重试读取修改结果
            </Button>
          </p>
        ) : null}
        <DocumentEditor
          showToolbar
          documentId={document.id}
          workspaceId={document.ownerId ?? document.workspaceId}
          content={content}
          onChange={edit}
          editable={
            viewMode === 'edit' &&
            !editingDisabled &&
            !preparingCreation &&
            !createPageBusy &&
            agentApplying !== document.id
          }
          onCompositionChange={handleCompositionChange}
          onAgentSelection={(snapshot, command) =>
            startAgentSelectionCommand({
              documentId: document.id,
              title,
              baseRevision: saveState.revision,
              snapshot,
              command,
              prepareEdit: prepareAgentEdit,
              onError: setAgentSelectionError,
            })
          }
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
        {agentSelectionError ? <p role="alert">{agentSelectionError}</p> : null}
        {draftCheckState === 'checking' ? (
          <span className="sr-only" role="status">
            正在检查本地草稿…
          </span>
        ) : null}
        {!missingBlockTarget ? null : (
          <p className="block-target-notice" role="status">
            目标块已不存在
          </p>
        )}
        {saveState.status !== 'storage-error' ? null : (
          <div className="document-local-error" role="alert">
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
      <WorkspaceContent
        editor={editor}
        api={api}
        workspaceId={document.ownerId ?? document.workspaceId}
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
        onDocumentTitleCompositionChange={handleCompositionChange}
        viewMode={viewMode}
        onViewModeChange={changeViewMode}
        viewModeChangeDisabledReason={viewModeLockedReason}
        backlinks={backlinks}
        referenceTargets={documentTree}
        tagsApi={tagsApi}
        searchQuery={searchQuery}
        onSearchQueryChange={onSearchQueryChange}
        searchApi={searchApi}
        documentContent={content}
        documentEditingDisabled={
          editingDisabled || preparingCreation || createPageBusy || agentApplying === document.id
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
              agentApplying === document.id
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
        prepareAgentEdit={prepareAgentEdit}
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
              title={title}
              beforeTrash={beforeTrash}
              trash={async () => {
                await trashDocument(documentTree.items);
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
  initialViewMode = 'edit',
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
        workspaceId={
          documentQuery.data?.ownerId ??
          documentQuery.data?.workspaceId ??
          targetPage?.ownerId ??
          targetPage?.workspaceId
        }
        tagsApi={tagsApi}
        documentEditingDisabled
        onCreatePage={onCreatePage}
        createPageBusy={createPageBusy}
        createPageError={createPageError}
        editor={<LoadingPlaceholder article label="正在加载文档…" />}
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
      initialViewMode={initialViewMode}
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
