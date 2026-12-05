import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import type { AssetApi } from '../assets/asset-api';
import type { WorkspaceExportApi } from '../exports/export-api';
import type { WorkspaceImportApi } from '../imports/import-api';
import type { DocumentSearchApi } from '../search/use-document-search';
import { createTrashApi, type TrashApi } from '../trash/trash-api';
import type { ContextTab } from '../workspace/panels/context-panel';
import type { DocumentTreeItem } from '../workspace/tree/document-tree';
import { documentTreeQueryKey } from '../workspace/tree/use-document-tree';
import { DocumentWorkspaceHost, WorkspaceContent } from '../workspace/workspace-content';
import { LoadedDocumentPage } from './document-page-loaded';
import type { DocumentDepartureGuard } from './editing/document-departure';
import { useDocumentMutationPending } from './editing/document-mutations';
import { type DraftRepository, DraftStore } from './editing/draft-store';
import { type DocumentVersionApi, useDocumentVersionApi } from './history/use-document-versions';
import type { DocumentTagsApi } from './tags/use-document-tags';
import { type DocumentApi, DocumentNotFoundError, useDocument, useDocumentApi } from './use-document';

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
