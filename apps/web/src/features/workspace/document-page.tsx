import { Spinner } from '@dontskb/ui/kit/spinner';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { ToastNotice } from '../../ui/toast-notice';
import { PublishAction } from '../blog/publish-dialog';
import { ShareAction } from '../blog/share-dialog';
import {
  type DocumentEditorOptions,
  DocumentSessionEditor,
  DocumentSessionHistory,
  documentSaveIndicator,
} from '../documents/document-session-view';
import { type DraftRepository, DraftStore } from '../documents/editing/draft-store';
import {
  type EditingSessionOptions,
  useDocumentEditingSession,
} from '../documents/editing/use-document-editing-session';
import { type DocumentVersionApi, useDocumentVersionApi } from '../documents/history/use-document-versions';
import { useBacklinks } from '../documents/references/use-backlinks';
import { DocumentNotFoundError, useDocument, useDocumentApi } from '../documents/use-document';
import { type DocumentTreeState, useDocumentTree } from '../documents/use-document-tree';
import { useRecordDocumentVisit } from '../navigation/use-document-navigation';
import { useAgentDocumentWrite } from '../personal-agent/approval/use-agent-document-write';
import { CurrentDocumentTrashAction } from '../trash/current-document-trash-action';
import { createTrashApi } from '../trash/trash-api';
import type { ContextTab } from './panels/context-panel';
import { type DocumentNavigationProps, useDocumentPageNavigation } from './use-document-page-navigation';
import { DocumentWorkspaceHost, WorkspaceContent } from './workspace-content';
import type { WorkspaceShellProps } from './workspace-shell';

const defaultDraftStore = new DraftStore();

type PageShellProps = Pick<
  WorkspaceShellProps,
  | 'api'
  | 'trashApi'
  | 'tagsApi'
  | 'createPageError'
  | 'searchQuery'
  | 'onSearchQueryChange'
  | 'searchApi'
  | 'exportApi'
  | 'importApi'
>;

interface DocumentPageProps extends PageShellProps, DocumentNavigationProps, DocumentEditorOptions {
  documentId: string;
  drafts?: DraftRepository | undefined;
  saveDelayMs?: number | undefined;
  versionApi?: DocumentVersionApi | undefined;
  onTrashed?: (() => void) | undefined;
}

export function DocumentPage(props: DocumentPageProps) {
  // Each visit checks pending mutations afresh while the workspace stays mounted.
  return (
    <DocumentWorkspaceHost>
      <DocumentPageEntry key={props.documentId} {...props} />
    </DocumentWorkspaceHost>
  );
}

function DocumentPageEntry({
  documentId,
  api: providedApi,
  trashApi: providedTrashApi,
  versionApi: providedVersionApi,
  drafts = defaultDraftStore,
  saveDelayMs = 800,
  tagsApi,
  targetBlockId,
  blockNavigationToken,
  assetApi,
  onPendingUploadsChange,
  onDepartureGuardChange,
  onTrashed,
  onOpenDocument,
  onCreatePage,
  createPageBusy = false,
  ...page
}: DocumentPageProps) {
  const apiClient = useBackendClient();
  const trashApi = useMemo(() => providedTrashApi ?? createTrashApi(apiClient), [apiClient, providedTrashApi]);
  const api = useDocumentApi(providedApi);
  const versionApi = useDocumentVersionApi(providedVersionApi);
  const [activeContextTab, setActiveContextTab] = useState<ContextTab>('References');
  const controllerMounted = useRef(false);
  const onControllerMounted = useCallback(() => {
    controllerMounted.current = true;
    return () => {
      controllerMounted.current = false;
    };
  }, []);
  const { document, isPending, error, mutationPending, reload } = useDocument(documentId, api);
  // Tree metadata can arrive before the body on a direct route load.
  const tree = useDocumentTree(api, { workspaceId: document?.ownerId });

  const shell = {
    ...page,
    api,
    trashApi,
    currentDocumentId: documentId,
    onOpenDocument,
    onCreatePage,
    createPageBusy,
    activeContextTab,
    onActiveContextTabChange: setActiveContextTab,
  };
  if (isPending || (mutationPending && !controllerMounted.current)) {
    const targetPage = tree.items.find(item => item.id === documentId);
    return (
      <WorkspaceContent
        {...shell}
        documentTitle={document?.title ?? targetPage?.title ?? '正在打开页面'}
        workspaceId={document?.ownerId ?? targetPage?.ownerId}
        tagsApi={tagsApi}
        documentEditingDisabled
        editor={<LoadingPlaceholder article hideTitle label="正在加载文档…" />}
        documentLoading
        saveStatus="saved"
        exportDisabledReason="文档仍在加载，暂时无法导出。"
      />
    );
  }
  if (error instanceof DocumentNotFoundError || document === undefined) {
    return (
      <WorkspaceContent
        {...shell}
        documentTitle="无法加载文档"
        editor={<p role="alert">无法加载此文档。</p>}
        saveStatus="offline"
        exportDisabledReason="无法确认当前文档内容，请先重新加载文档。"
      />
    );
  }

  return (
    <LoadedDocumentPage
      onControllerMounted={onControllerMounted}
      options={{ document, api, drafts, saveDelayMs, reload, versionApi, trashApi }}
      tree={tree}
      shell={{ ...shell, tagsApi }}
      editor={{ targetBlockId, blockNavigationToken, assetApi, onPendingUploadsChange }}
      onDepartureGuardChange={onDepartureGuardChange}
      onTrashed={onTrashed}
    />
  );
}

function LoadedDocumentPage({
  onControllerMounted,
  options,
  tree,
  shell,
  editor,
  onDepartureGuardChange,
  onTrashed,
}: {
  onControllerMounted: () => () => void;
  options: EditingSessionOptions;
  tree: DocumentTreeState;
  shell: PageShellProps &
    DocumentNavigationProps &
    Pick<WorkspaceShellProps, 'currentDocumentId' | 'activeContextTab' | 'onActiveContextTabChange'>;
  editor: DocumentEditorOptions;
  onDepartureGuardChange: DocumentPageProps['onDepartureGuardChange'];
  onTrashed: DocumentPageProps['onTrashed'];
}) {
  useLayoutEffect(onControllerMounted, [onControllerMounted]);
  const { document, api, versionApi } = options;
  useRecordDocumentVisit(document.id);
  const backlinks = useBacklinks(document.id, api);
  const externalWrite = useAgentDocumentWrite(document.id);
  const session = useDocumentEditingSession({ ...options, externalWrite });
  const { content, title, guardDeparture, beforePublish, exportDisabledReason } = session;
  const navigation = useDocumentPageNavigation({
    documentId: document.id,
    items: tree.items,
    guardDeparture,
    onOpenDocument: shell.onOpenDocument,
    onCreatePage: shell.onCreatePage,
    createPageBusy: shell.createPageBusy,
    onDepartureGuardChange,
  });
  const disabled = session.editingDisabled || navigation.creating;
  return (
    <>
      {navigation.openingPage && (
        <ToastNotice>
          <Spinner className="me-1.5 align-middle" />
          {navigation.openingPage}
        </ToastNotice>
      )}
      <WorkspaceContent
        {...shell}
        {...documentSaveIndicator(session)}
        editor={
          <DocumentSessionEditor
            {...editor}
            document={document}
            session={session}
            treeItems={tree.items}
            disabled={disabled}
            onOpenDocument={navigation.openDocument}
            onOpenCopy={navigation.openCopy}
          />
        }
        workspaceId={document.ownerId}
        documentPreparing={session.draftCheckState === 'checking'}
        documentRevision={session.saveState.revision}
        onOpenDocument={navigation.openDocument}
        beforeWorkspaceNavigation={guardDeparture}
        onMoveDocument={session.moveDocument}
        documentTitle={title}
        onCreatePage={navigation.createPage}
        createPageBusy={navigation.creating}
        onDocumentTitleChange={session.rename}
        onDocumentTitleCompositionChange={session.updateCompositionState}
        backlinks={backlinks}
        referenceTargets={tree}
        documentContent={content}
        documentEditingDisabled={disabled}
        history={<DocumentSessionHistory documentId={document.id} session={session} api={versionApi} />}
        beforeExport={session.beforeExport}
        beforeAgentApply={session.beforeExternalWrite}
        beforeAgentEdit={() => session.prepareAgentEdit({ title, content })}
        exportDisabledReason={exportDisabledReason}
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
              beforeTrash={session.beforeTrash}
              trash={async () => {
                await session.trashDocument();
                onTrashed?.();
              }}
            />
          </>
        }
      />
    </>
  );
}
