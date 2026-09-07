import type { EditorDocument } from '@dontskb/editor';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { DocumentEditor } from '../editor/document-editor';
import type { AssetApi } from '../assets/asset-api';
import { pendingUploadNavigationMessage } from '../assets/pending-upload-warning';
import { createInternalLinkItems } from '../editor/internal-link-items';
import type { DocumentSearchApi } from '../search/use-document-search';
import type { WorkspaceExportApi } from '../exports/export-api';
import type { WorkspaceImportApi } from '../imports/import-api';
import { CurrentDocumentTrashAction } from '../trash/current-document-trash-action';
import { createTrashApi, type TrashApi } from '../trash/trash-api';
import { useApiClient } from '../../app/providers';
import { DocumentWorkspaceHost, WorkspaceContent } from '../workspace/workspace-content';
import type { ContextTab } from '../workspace/context-panel';
import { documentTreeQueryKey, useDocumentTree } from '../workspace/use-document-tree';
import type { DocumentTreeItem } from '../workspace/document-tree';
import { ConflictDialog } from './conflict-dialog';
import { useDocumentMutationPending } from './document-mutations';
import {
  DraftStore,
  UnsupportedDraftContentVersionError,
  type DocumentDraft,
  type DraftRepository,
} from './draft-store';
import { SaveController } from './save-controller';
import { VersionHistory } from './version-history';
import { type DocumentVersionApi, useDocumentVersionApi } from './use-document-versions';
import { useBacklinks } from './use-backlinks';
import type { DocumentTagsApi } from './use-document-tags';
import {
  type DocumentApi,
  DocumentNotFoundError,
  type DocumentSnapshot,
  type MoveDocumentInput,
  useDocument,
  useDocumentApi,
} from './use-document';

const defaultDraftStore = new DraftStore();

function documentSubtreeIds(rootId: string, items: readonly DocumentTreeItem[]): readonly string[] {
  const children = new Map<string, string[]>();
  for (const item of items) {
    if (item.parentId === null) continue;
    const siblings = children.get(item.parentId) ?? [];
    siblings.push(item.id);
    children.set(item.parentId, siblings);
  }
  const result: string[] = [];
  const visited = new Set<string>();
  const pending = [rootId];
  while (pending.length > 0) {
    const id = pending.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    result.push(id);
    pending.push(...(children.get(id) ?? []));
  }
  return result;
}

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
  onDepartureCheckpointChange?: ((checkpoint: (() => Promise<void>) | undefined) => void) | undefined;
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
  onDepartureCheckpointChange?: ((checkpoint: (() => Promise<void>) | undefined) => void) | undefined;
  exportApi?: WorkspaceExportApi | undefined;
  importApi?: WorkspaceImportApi | undefined;
  trashApi: TrashApi;
  onTrashed?: (() => void) | undefined;
}

function RecoveryDialog({
  onRestore,
  onUseServer,
}: {
  onRestore: () => void;
  onUseServer: () => void;
}) {
  return (
    <div className="document-dialog-backdrop">
      <section className="document-dialog" role="dialog" aria-modal="true" aria-labelledby="recovery-dialog-title">
        <div className="document-dialog-kicker">未确认的本地修改</div>
        <h2 id="recovery-dialog-title">发现本地草稿</h2>
        <p>上次编辑留下了一份尚未由服务器确认的草稿。请选择要继续使用的版本。</p>
        <div className="document-dialog-actions">
          <button type="button" onClick={onRestore} autoFocus>恢复草稿</button>
          <button type="button" onClick={onUseServer}>使用服务器版本</button>
        </div>
      </section>
    </div>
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
  onDepartureCheckpointChange,
  exportApi,
  importApi,
  trashApi,
  onTrashed,
}: LoadedDocumentPageProps) {
  useLayoutEffect(onControllerMounted, [onControllerMounted]);
  const queryClient = useQueryClient();
  const documentTree = useDocumentTree(api, document.workspaceId);
  const internalLinkItems = useMemo(
    () => createInternalLinkItems(documentTree.items),
    [documentTree.items],
  );
  const backlinks = useBacklinks(document.id, api);
  const [content, setContent] = useState<EditorDocument>(() => document.content);
  const [title, setTitle] = useState(() => document.title);
  const [draftCheckState, setDraftCheckState] = useState<'checking' | 'ready' | 'error'>('checking');
  const [draftCheckError, setDraftCheckError] = useState<Error | undefined>();
  const [draftCheckAttempt, setDraftCheckAttempt] = useState(0);
  const [recoveryDraft, setRecoveryDraft] = useState<DocumentDraft | null>(null);
  const [conflictDismissed, setConflictDismissed] = useState(false);
  const [conflictBusy, setConflictBusy] = useState(false);
  const [conflictActionError, setConflictActionError] = useState<string | undefined>();
  const [missingBlockTarget, setMissingBlockTarget] = useState(false);
  const [hasPendingUploads, setHasPendingUploads] = useState(false);
  const [preparingCreation, setPreparingCreation] = useState(false);
  const creationInProgress = useRef(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [controller] = useState(() => new SaveController({
    documentId: document.id,
    revision: document.revision,
    api,
    drafts,
    delayMs: saveDelayMs,
    onSaved: ({ content: savedContent, revision, title: savedTitle }) => {
      queryClient.setQueryData<DocumentSnapshot>(['document', document.id], (cachedDocument) => (
        cachedDocument === undefined
          ? cachedDocument
          : {
              ...cachedDocument,
              content: savedContent,
              revision,
              ...(savedTitle === undefined ? {} : { title: savedTitle }),
            }
      ));
      queryClient.setQueryData<readonly DocumentTreeItem[]>(documentTreeQueryKey, (items) => (
        items?.map((item) => item.id !== document.id
          ? item
          : { ...item, revision, ...(savedTitle === undefined ? {} : { title: savedTitle }) })
      ));
    },
  }));
  const subscribe = useCallback((listener: () => void) => controller.subscribe(listener), [controller]);
  const getSnapshot = useCallback(() => controller.state(), [controller]);
  const saveState = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const moveDocument = async (input: MoveDocumentInput) => {
    if (input.documentId === document.id) {
      return controller.mutateRevision((baseRevision) => api.moveDocument({ ...input, baseRevision }));
    }
    await controller.flush();
    return api.moveDocument(input);
  };

  const checkpointDocument = useCallback(() => controller.coordinateRevision(
    (baseRevision) => versionApi.checkpoint(document.id, baseRevision),
  ), [controller, document.id, versionApi]);

  const checkpointBeforeDeparture = useCallback(async () => {
    await controller.flush();
    if (controller.state().status !== 'saved') return;
    try {
      await checkpointDocument();
    } catch {
      // Keep the existing navigation escape hatch when only recoverability
      // metadata is unavailable. Unsaved edits still remain draft-protected.
    }
  }, [checkpointDocument, controller]);

  useLayoutEffect(() => {
    onDepartureCheckpointChange?.(checkpointBeforeDeparture);
    return () => onDepartureCheckpointChange?.(undefined);
  }, [checkpointBeforeDeparture, onDepartureCheckpointChange]);

  const openDocument = async (nextDocumentId: string, blockId?: string) => {
    // Outline/search jumps within this editor do not leave the document. Keep
    // them usable while autosave, uploads or checkpoint requests are pending.
    if (nextDocumentId === document.id && blockId !== undefined) {
      onOpenDocument?.(nextDocumentId, blockId);
      return;
    }
    if (
      hasPendingUploads
      && !window.confirm(pendingUploadNavigationMessage)
    ) {
      return;
    }
    try {
      await checkpointBeforeDeparture();
    } finally {
      onOpenDocument?.(nextDocumentId, blockId);
    }
  };

  const createPage = async (parentId: string | null) => {
    if (creationInProgress.current || createPageBusy) return;
    if (
      hasPendingUploads
      && !window.confirm(pendingUploadNavigationMessage)
    ) {
      return;
    }
    creationInProgress.current = true;
    setPreparingCreation(true);
    try {
      await checkpointBeforeDeparture();
    } finally {
      onCreatePage?.(parentId);
      creationInProgress.current = false;
      setPreparingCreation(false);
    }
  };

  useEffect(() => {
    let active = true;
    setDraftCheckState('checking');
    setDraftCheckError(undefined);
    void drafts.get(document.id).then(
      (draft) => {
        if (active) {
          setRecoveryDraft(draft ?? null);
          setDraftCheckState('ready');
        }
      },
      (error) => {
        if (active) {
          setDraftCheckError(error instanceof Error ? error : new Error('Unknown local draft error.'));
          setDraftCheckState('error');
        }
      },
    );
    return () => {
      active = false;
    };
  }, [document.id, draftCheckAttempt, drafts]);

  useEffect(() => () => {
    void controller.dispose({ flush: true });
  }, [controller]);

  useEffect(() => {
    if (saveState.status === 'conflict') {
      setConflictDismissed(false);
    }
  }, [saveState.status]);

  useEffect(() => {
    if (!controller.hasUnprotectedChanges()) {
      return undefined;
    }
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  }, [controller, saveState]);

  const revisionConflictDraft = recoveryDraft !== null && recoveryDraft.baseRevision !== document.revision
    ? recoveryDraft
    : null;
  const regularRecoveryDraft = recoveryDraft !== null && recoveryDraft.baseRevision === document.revision
    ? recoveryDraft
    : null;
  const unsupportedDraftError = draftCheckError instanceof UnsupportedDraftContentVersionError
    ? draftCheckError
    : undefined;

  const edit = (nextContent: EditorDocument) => {
    if (draftCheckState !== 'ready' || recoveryDraft !== null || restoreBusy) return;
    setContent(nextContent);
    void controller.edit(nextContent, title);
  };

  const updateCompositionState = (isComposing: boolean) => {
    if (isComposing) {
      controller.pause();
    } else {
      controller.resume();
    }
  };

  const rename = (nextTitle: string) => {
    if (draftCheckState !== 'ready' || recoveryDraft !== null || restoreBusy) return;
    setTitle(nextTitle);
    void controller.edit(content, nextTitle);
  };

  const restoreVersion = async (versionId: string) => {
    if (unsupportedDraftError !== undefined) {
      throw new Error('Upgrade DontsKb before restoring history while a newer local draft is retained.');
    }
    if (hasPendingUploads) throw new Error('Finish uploads before restoring a version.');
    setRestoreBusy(true);
    try {
      const restored = await controller.mutateRevision(
        (baseRevision) => versionApi.restore(document.id, versionId, baseRevision),
      );
      setContent(restored.content);
      setTitle(restored.title);
      queryClient.setQueryData<DocumentSnapshot>(['document', document.id], (cached) => ({
        ...(cached ?? document),
        ...restored,
      }));
      queryClient.setQueryData<readonly DocumentTreeItem[]>(documentTreeQueryKey, (items) => (
        items?.map((item) => item.id === document.id
          ? { ...item, title: restored.title, revision: restored.revision }
          : item)
      ));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['backlinks', document.id] }),
        queryClient.invalidateQueries({ queryKey: documentTreeQueryKey }),
      ]);
    } finally {
      setRestoreBusy(false);
    }
  };

  const restoreDraft = () => {
    if (regularRecoveryDraft === null) {
      return;
    }
    setContent(regularRecoveryDraft.content);
    if (regularRecoveryDraft.title !== undefined) {
      setTitle(regularRecoveryDraft.title);
    }
    setRecoveryDraft(null);
    void controller.edit(regularRecoveryDraft.content, regularRecoveryDraft.title ?? title);
  };

  const useServerRecovery = async () => {
    if (recoveryDraft !== null) {
      await drafts.delete(document.id, recoveryDraft.draftRevision);
    }
    setRecoveryDraft(null);
  };

  const keepConflictCopy = async () => {
    setConflictBusy(true);
    setConflictActionError(undefined);
    try {
      const draft = revisionConflictDraft ?? await drafts.get(document.id);
      if (draft === undefined) {
        return;
      }
      const copy = await api.createDocument({
        title: `${draft.title ?? title} 副本`,
        content: draft.content,
      });
      if (revisionConflictDraft === null) {
        await controller.resolveConflict(document.revision);
      } else {
        await drafts.delete(document.id, draft.draftRevision);
        setRecoveryDraft(null);
      }
      await openDocument(copy.id);
    } catch {
      setConflictActionError('无法保留副本，请重试。');
    } finally {
      setConflictBusy(false);
    }
  };

  const useServerConflict = async () => {
    setConflictBusy(true);
    setConflictActionError(undefined);
    try {
      const remote = await reload();
      if (revisionConflictDraft !== null) {
        await drafts.delete(document.id, revisionConflictDraft.draftRevision);
        setRecoveryDraft(null);
      }
      setContent(remote.content);
      setTitle(remote.title);
      await controller.resolveConflict(remote.revision);
      setConflictDismissed(false);
    } catch {
      setConflictActionError('无法加载服务器版本，请重试。');
    } finally {
      setConflictBusy(false);
    }
  };

  const hasConflict = saveState.status === 'conflict' || revisionConflictDraft !== null;
  const conflictOpen = hasConflict && !conflictDismissed;
  const exportDisabledReason = draftCheckState === 'checking'
    ? '正在检查本地草稿，暂时无法导出。'
    : draftCheckState === 'error'
      ? '本地草稿检查失败，请先处理后再导出。'
      : recoveryDraft !== null
        ? '请先处理待恢复的本地草稿。'
        : hasPendingUploads
          ? '请先完成或移除正在上传的文件。'
          : hasConflict
            ? '请先处理保存冲突。'
            : restoreBusy
              ? '历史版本正在恢复，请完成后再导出。'
              : saveState.status === 'storage-error'
                ? '本地草稿保存失败，请重试保存后再导出。'
                : saveState.status === 'offline'
                  ? '当前修改尚未保存到服务器，请重试保存后再导出。'
                  : undefined;
  const beforeExport = async () => {
    await controller.flush();
    const status = controller.state().status;
    if (status !== 'saved') {
      throw new Error(status === 'conflict'
        ? '请先处理保存冲突。'
        : status === 'storage-error'
          ? '本地草稿保存失败，请重试保存后再导出。'
          : '当前修改尚未保存到服务器，请重试保存后再导出。');
    }
  };
  const beforeTrash = async () => {
    if (exportDisabledReason !== undefined) {
      throw new Error(exportDisabledReason.replace(/导出/g, '移入回收站'));
    }
    await controller.flush();
    const status = controller.state().status;
    if (status !== 'saved') {
      throw new Error(status === 'conflict'
        ? '请先处理保存冲突。'
        : status === 'storage-error'
          ? '本地草稿保存失败，本地修改仍保留在此设备。'
          : '页面可能已在另一个标签页移入回收站；本地草稿仍保留在此设备。');
    }
  };
  const trashDocument = async () => {
    const trashedDocumentIds = documentSubtreeIds(document.id, documentTree.items);
    await controller.mutateRevision((baseRevision) => trashApi.trash(document.id, baseRevision));
    await Promise.all(trashedDocumentIds.map(documentId => (
      queryClient.cancelQueries({ queryKey: ['document', documentId], exact: true })
    )));
    trashedDocumentIds.forEach(documentId => {
      queryClient.removeQueries({ queryKey: ['document', documentId], exact: true });
    });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: documentTreeQueryKey }),
      queryClient.invalidateQueries({ queryKey: ['document-search'] }),
      queryClient.invalidateQueries({ queryKey: ['workspace-tags'] }),
      queryClient.invalidateQueries({ queryKey: ['document-tags'] }),
      queryClient.invalidateQueries({ queryKey: ['backlinks'] }),
      queryClient.invalidateQueries({ queryKey: ['document-trash'] }),
    ]);
    onTrashed?.();
  };
  let editor;
  if (regularRecoveryDraft !== null) {
    editor = <p className="document-loading" role="status">正在检查本地草稿…</p>;
  } else if (draftCheckState === 'error') {
    editor = (
      <section className="document-local-error" role="alert">
        <p>{unsupportedDraftError === undefined
          ? '本地草稿不可用。你可以重试读取，或明确选择继续编辑服务器版本。'
          : `这份本地草稿使用了较新的内容版本（${unsupportedDraftError.contentSchemaVersion}），当前版本无法安全打开或编辑。草稿原始数据仍保留在本机；请升级 DontsKb 后重试。`}</p>
        <div className="document-dialog-actions">
          <button type="button" onClick={() => setDraftCheckAttempt((attempt) => attempt + 1)}>重试读取草稿</button>
          {unsupportedDraftError === undefined
            ? <button type="button" onClick={() => setDraftCheckState('ready')}>继续编辑</button>
            : null}
        </div>
      </section>
    );
  } else {
    editor = (
      <>
        <DocumentEditor
          documentId={document.id}
          workspaceId={document.workspaceId}
          content={content}
          onChange={edit}
          editable={draftCheckState === 'ready' && revisionConflictDraft === null && !restoreBusy}
          onCompositionChange={updateCompositionState}
          internalLinkItems={internalLinkItems}
          onOpenInternalLink={(documentId, blockId) => void openDocument(documentId, blockId)}
          targetBlockId={targetBlockId}
          blockNavigationToken={blockNavigationToken}
          onBlockTargetMissing={setMissingBlockTarget}
          assetApi={assetApi}
          onPendingUploadsChange={(pending) => {
            setHasPendingUploads(pending);
            onPendingUploadsChange?.(pending);
          }}
        />
        {draftCheckState === 'checking' ? <span className="sr-only" role="status">正在检查本地草稿…</span> : null}
        {!missingBlockTarget ? null : (
          <p className="block-target-notice" role="status">目标块已不存在</p>
        )}
        {saveState.status !== 'storage-error' ? null : (
          <div className="document-local-error" role="alert">
            <p>本地草稿保存失败。这次修改仍保留在当前页面中。</p>
            <button type="button" onClick={() => void controller.retryDraftStorage()}>重试保存草稿</button>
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
        workspaceId={document.workspaceId}
        currentDocumentId={document.id}
        onOpenDocument={openDocument}
        onMoveDocument={moveDocument}
        documentTitle={title}
        saveStatus={hasConflict ? 'conflict' : saveState.status}
        onSaveStatusClick={hasConflict ? () => setConflictDismissed(false)
          : saveState.status === 'storage-error' ? () => void controller.retryDraftStorage()
          : saveState.status === 'offline' ? () => void controller.flush() : undefined}
        saveStatusDescription={hasConflict ? '服务器上有更新版本，请选择如何保留修改。'
          : saveState.status === 'storage-error' ? '本地草稿保存失败，修改仍在当前页面中，请重试后再离开。'
          : saveState.status === 'offline' ? (controller.hasUnprotectedChanges()
            ? '修改尚未完整保存，请保持页面打开并重试。'
            : '修改已保存在本机，暂未同步到服务器。请检查网络后重试。')
          : saveState.status === 'saved' ? '修改已保存到服务器。' : '正在保存修改…'}
        onCreatePage={onCreatePage === undefined ? undefined : createPage}
        createPageBusy={createPageBusy || preparingCreation}
        createPageError={createPageError}
        onDocumentTitleChange={rename}
        backlinks={backlinks}
        tagsApi={tagsApi}
        searchQuery={searchQuery}
        onSearchQueryChange={onSearchQueryChange}
        searchApi={searchApi}
        documentContent={content}
        documentEditingDisabled={draftCheckState !== 'ready' || recoveryDraft !== null || restoreBusy}
        history={(
          <VersionHistory
            documentId={document.id}
            api={versionApi}
            onCheckpoint={async () => { await checkpointDocument(); }}
            onRestore={restoreVersion}
            restoreDisabledReason={unsupportedDraftError === undefined
              ? (hasPendingUploads ? '请先完成或移除正在上传的文件。' : undefined)
              : '请先升级 DontsKb 并恢复较新版本的本地草稿。'}
          />
        )}
        activeContextTab={activeContextTab}
        onActiveContextTabChange={onActiveContextTabChange}
        exportApi={exportApi}
        beforeExport={beforeExport}
        exportDisabledReason={exportDisabledReason}
        importApi={importApi}
        trashApi={trashApi}
        currentPageAction={(
          <CurrentDocumentTrashAction
            title={title}
            beforeTrash={beforeTrash}
            trash={trashDocument}
          />
        )}
      />
      {regularRecoveryDraft === null ? null : (
        <RecoveryDialog
          onRestore={restoreDraft}
          onUseServer={() => void useServerRecovery()}
        />
      )}
      {!conflictOpen ? null : (
        <ConflictDialog
          busy={conflictBusy}
          error={conflictActionError}
          title={revisionConflictDraft === null ? undefined : '草稿版本冲突'}
          message={revisionConflictDraft === null
            ? undefined
            : '这份本地草稿基于另一个服务器版本。请选择保留副本或使用服务器版本；DontsKb 不会自动改写结构化内容。'}
          onKeepCopy={() => void keepConflictCopy()}
          onUseServer={() => void useServerConflict()}
          onLater={() => setConflictDismissed(true)}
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
  onDepartureCheckpointChange,
  exportApi,
  importApi,
  trashApi: providedTrashApi,
  onTrashed,
}: DocumentPageProps) {
  const apiClient = useApiClient();
  const defaultTrashApi = useMemo(() => createTrashApi(apiClient), [apiClient]);
  const trashApi = providedTrashApi ?? defaultTrashApi;
  const api = useDocumentApi(providedApi);
  const versionApi = useDocumentVersionApi(providedVersionApi);
  const mutationPending = useDocumentMutationPending(documentId);
  const [activeContextTab, setActiveContextTab] = useState<ContextTab>('Outline');
  const controllerMounted = useRef(false);
  const onControllerMounted = useCallback(() => {
    controllerMounted.current = true;
    return () => { controllerMounted.current = false; };
  }, []);
  const documentQuery = useDocument(documentId, api);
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
        documentTitle="正在加载…"
        onCreatePage={onCreatePage}
        createPageBusy={createPageBusy}
        createPageError={createPageError}
        editor={<p role="status">正在加载文档…</p>}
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
      onDepartureCheckpointChange={onDepartureCheckpointChange}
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
  return <DocumentWorkspaceHost><DocumentPageEntry key={props.documentId} {...props} /></DocumentWorkspaceHost>;
}
