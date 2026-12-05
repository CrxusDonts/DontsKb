import type { EditorDocument } from '@dontskb/editor';
import { IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { QueryClientContext } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { Sparkles } from 'lucide-react';
import { lazy, type ReactNode, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useThemePreference } from '../../app/theme';
import { useAccountId } from '../auth/account-scope';
import type { SaveStatus } from '../documents/editing/save-controller';
import { PeekDocumentContext } from '../documents/peek-document-context';
import type { ReferenceTargets } from '../documents/references/document-references';
import type { BacklinksState } from '../documents/references/use-backlinks';
import type { DocumentTagsApi } from '../documents/tags/use-document-tags';
import { type DocumentApi, useDocumentApi } from '../documents/use-document';
import { EditorToolbarHost, type ToolbarBinding } from '../editor/toolbars/format-toolbar';
import type { WorkspaceExportApi } from '../exports/export-api';
import type { WorkspaceImportApi } from '../imports/import-api';
import type { DocumentSearchApi } from '../search/use-document-search';
import { AppShell } from '../shell/app-shell';
import { MobileNav } from '../shell/mobile-nav';
import { PageActionSlotContext } from '../shell/page-action-slot';
import { useShellLayout } from '../shell/shell-layout-state';
import type { ShellArea } from '../shell/sidebar';
import type { TrashApi } from '../trash/trash-api';
import type { ContextTab } from './panels/context-panel';
import { useReadingFontPreference, useReadingWidthPreference } from './reading-preference';
import { useAgentDocumentBridge } from './use-agent-document-bridge';
import { useWorkspaceNavigation } from './use-workspace-navigation';
import {
  resolveShellArea,
  useAutoFocusNewDocumentTitle,
  useHtmlWorkspaceOpener,
  usePeekDocumentState,
  useWorkspaceRightPanelMount,
  useWorkspaceSearchState,
} from './use-workspace-shell-helpers';
import { useWorkspaceShellKeyboard } from './use-workspace-shell-keyboard';
import { WorkspaceAgentToggleContext } from './workspace-agent-toggle';
import { WorkspaceOverlays } from './workspace-overlays';
import { WorkspaceRightPanel } from './workspace-right-panel';
import { WorkspaceSaveIndicator } from './workspace-save-indicator';
import {
  buildWorkspacePaletteCommands,
  WorkspaceDocumentCanvas,
  WorkspaceSidebarSlot,
} from './workspace-shell-regions';
import { WorkspaceTopBar } from './workspace-top-bar';

const WorkspacePageAction = lazy(() =>
  import('./workspace-content-regions').then(m => ({ default: m.WorkspacePageAction })),
);

export interface WorkspaceShellProps {
  editor: ReactNode;
  sidebarContext?: ReactNode | ((closeSidebar: () => void) => ReactNode);
  pageTopBar?: ReactNode;
  collectionTitle?: string;
  contentLayout?: 'document' | 'collection' | 'home' | 'all-docs' | 'agent' | 'blog' | 'settings' | 'pending';
  pendingArea?: ShellArea | undefined;
  settingsHref?: string | undefined;
  navigationDisabled?: boolean | undefined;
  onNavigate?: ((href: string) => void) | undefined;
  activeTag?: string | undefined;
  beforeWorkspaceNavigation?: (() => Promise<boolean>) | undefined;
  documentTitle?: string | undefined;
  documentRevision?: number | undefined;
  documentLoading?: boolean;
  documentPreparing?: boolean;
  saveStatus?: SaveStatus | undefined;
  onSaveStatusClick?: (() => void) | undefined;
  saveStatusDescription?: string | undefined;
  api?: DocumentApi | undefined;
  workspaceId?: string | undefined;
  currentDocumentId?: string | undefined;
  onOpenDocument?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
  onMoveDocument?: DocumentApi['moveDocument'] | undefined;
  backlinks?: BacklinksState | undefined;
  referenceTargets?: ReferenceTargets | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  onCreatePage?: ((parentId: string | null) => void) | undefined;
  createPageBusy?: boolean | undefined;
  createPageError?: string | null | undefined;
  onDocumentTitleChange?: ((title: string) => void) | undefined;
  onDocumentTitleCompositionChange?: ((composing: boolean) => void) | undefined;
  searchQuery?: string | undefined;
  onSearchQueryChange?: ((query: string | undefined) => void) | undefined;
  searchApi?: DocumentSearchApi | undefined;
  documentContent?: EditorDocument | undefined;
  hasDocumentContent?: boolean | undefined;
  history?: ReactNode | undefined;
  documentEditingDisabled?: boolean | undefined;
  activeContextTab?: ContextTab | undefined;
  onActiveContextTabChange?: ((tab: ContextTab) => void) | undefined;
  exportApi?: WorkspaceExportApi | undefined;
  beforeExport?: (() => Promise<void>) | undefined;
  exportDisabledReason?: string | undefined;
  importApi?: WorkspaceImportApi | undefined;
  trashApi?: TrashApi | undefined;
  currentPageAction?: ReactNode | undefined;
  beforeAgentApply?: ((documentId: string) => Promise<boolean>) | undefined;
  beforeAgentEdit?: (() => Promise<number>) | undefined;
}

export function WorkspaceShell({
  editor,
  sidebarContext,
  pageTopBar,
  collectionTitle = '收集箱',
  contentLayout = 'document',
  pendingArea,
  settingsHref = '/settings',
  navigationDisabled = false,
  onNavigate,
  activeTag,
  beforeWorkspaceNavigation,
  documentTitle = '未命名页面',
  documentRevision,
  saveStatus = 'saved',
  documentLoading = false,
  documentPreparing = false,
  onSaveStatusClick,
  saveStatusDescription,
  api,
  workspaceId,
  currentDocumentId,
  onOpenDocument: providedOpenDocument,
  onMoveDocument,
  backlinks,
  referenceTargets,
  tagsApi,
  onCreatePage,
  createPageBusy = false,
  createPageError,
  onDocumentTitleChange,
  onDocumentTitleCompositionChange,
  searchQuery,
  onSearchQueryChange,
  searchApi,
  documentContent,
  hasDocumentContent,
  history,
  documentEditingDisabled = false,
  activeContextTab,
  onActiveContextTabChange,
  trashApi,
  currentPageAction,
  beforeAgentApply,
  beforeAgentEdit,
  importApi,
  exportApi,
  beforeExport,
  exportDisabledReason,
}: WorkspaceShellProps) {
  const [layout, dispatch] = useShellLayout();
  const queryClient = useContext(QueryClientContext);
  const htmlDocumentApi = useDocumentApi(api);
  const router = useRouter({ warn: false });
  const shellRef = useRef<HTMLDivElement>(null);
  const [theme, changeTheme] = useThemePreference();
  const [importOpen, setImportOpen] = useState(false);
  const [exportDocumentId, setExportDocumentId] = useState<string | null>(null);
  const [trashActionContainer, setTrashActionContainer] = useState<HTMLDivElement | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [pageActionContainer, setPageActionContainer] = useState<HTMLDivElement | null>(null);
  const moreTrigger = useRef<HTMLButtonElement>(null);
  const moreFocusTransfer = useRef(false);
  const documentLayout = contentLayout === 'document';
  const activeArea = resolveShellArea(contentLayout, pendingArea);
  const agentPanelEnabled = contentLayout !== 'settings' && contentLayout !== 'agent' && !navigationDisabled;
  const focusMode = documentLayout && Boolean(layout.focusMode);
  const contextOpen = documentLayout && !focusMode && layout.rightPanel === 'details';
  const agentOpen = agentPanelEnabled && !focusMode && layout.rightPanel === 'agent';
  const [topBarScrolled, setTopBarScrolled] = useState(false);
  const { peekTarget, peekController, closePeek } = usePeekDocumentState();
  const {
    searchInput,
    setSearchInput,
    searchMounted,
    searchOpen,
    setSearchOpen,
    openSearch,
    resetSearchSelection,
    markSearchSelection,
  } = useWorkspaceSearchState(searchQuery, navigationDisabled);
  const [localContextTab, setLocalContextTab] = useState<ContextTab>('Outline');
  const [toolbarBinding, setToolbarBinding] = useState<ToolbarBinding | null>(null);
  const accountId = useAccountId();
  const accountScope = accountId ?? workspaceId;
  const { detailsMounted, agentMounted, hasMountedRightPanel } = useWorkspaceRightPanelMount({
    accountScope,
    documentLayout,
    agentPanelEnabled,
    contextOpen,
    agentOpen,
  });
  const rightPanelOpen = contextOpen || agentOpen;
  const { htmlWorkspace, htmlOpenError, closeHtmlWorkspace, createHtml } = useHtmlWorkspaceOpener({
    router,
    queryClient,
    accountId,
    beforeWorkspaceNavigation,
  });
  const [readingWidth] = useReadingWidthPreference();
  const [readingFont] = useReadingFontPreference();
  const selectedContextTab = activeContextTab ?? localContextTab;
  const selectContextTab = (tab: ContextTab) => {
    setLocalContextTab(tab);
    onActiveContextTabChange?.(tab);
  };
  const expandContext = () => {
    if (!contextOpen) dispatch({ type: 'togglePanel', panel: 'details' });
  };
  const closePanel = useCallback(() => dispatch({ type: 'closePanel' }), [dispatch]);
  const openAgentPanel = useCallback(() => {
    dispatch({ type: 'togglePanel', panel: 'agent' });
  }, [dispatch]);
  useEffect(() => {
    dispatch({ type: 'setDrawer', open: false });
    setTopBarScrolled(false);
  }, [currentDocumentId, contentLayout, dispatch]);
  useEffect(() => {
    if (!documentLayout && layout.focusMode) {
      dispatch({ type: 'setFocusMode', active: false });
    }
  }, [documentLayout, layout.focusMode, dispatch]);
  const {
    navigate,
    openDocument: onOpenDocument,
    utilityHref,
    openSettings,
    openShortcuts,
    openTrash,
    openFromPanel,
    createPageWithTitle,
  } = useWorkspaceNavigation({
    shellRef,
    currentDocumentId,
    documentLoading,
    documentPreparing,
    readingWidth,
    readingFont,
    beforeWorkspaceNavigation,
    navigationDisabled,
    onNavigate,
    onOpenDocument: providedOpenDocument,
    dispatch,
    closePanel,
    router,
    queryClient,
    api: htmlDocumentApi,
  });
  const openQuickCapture = () => {
    void navigate('/captures').then(ok => {
      if (!ok) return;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => window.dispatchEvent(new Event('dontskb:capture-compose'))),
      );
    });
  };
  useWorkspaceShellKeyboard({
    shellRef,
    documentLayout,
    focusMode,
    agentPanelEnabled,
    disabled: navigationDisabled,
    createPageEnabled: !createPageBusy && (contentLayout === 'home' || contentLayout === 'all-docs' || documentLayout),
    onCreatePage,
    onSearch: openSearch,
    onShortcuts: openShortcuts,
    dispatch,
  });
  useAutoFocusNewDocumentTitle({
    shellRef,
    currentDocumentId,
    documentLoading,
    documentPreparing,
    documentEditingDisabled,
    hasTitleChangeHandler: onDocumentTitleChange !== undefined,
    documentRevision,
    documentTitle,
  });
  const saveState = (
    <WorkspaceSaveIndicator
      saveStatus={saveStatus}
      saveStatusDescription={saveStatusDescription}
      onSaveStatusClick={onSaveStatusClick}
    />
  );
  const {
    agentSelection,
    clearAgentSelection,
    canInsertIntoDocument,
    hasActiveSelection,
    insertIntoDocument,
    createPageFromAnswer,
    askAgentContextValue,
  } = useAgentDocumentBridge({
    currentDocumentId,
    documentLayout,
    documentEditingDisabled,
    toolbarBinding,
    rightPanel: layout.rightPanel,
    onOpenAgentPanel: openAgentPanel,
    beforeWorkspaceNavigation,
    beforeAgentEdit,
    api: htmlDocumentApi,
    queryClient,
    router,
    onOpenDocument,
  });
  const paletteCommands = buildWorkspacePaletteCommands({
    createHtml,
    onCreatePage,
    beforeWorkspaceNavigation,
    onOpenImport: () => setImportOpen(true),
    navigate,
    settingsHref,
    theme,
    changeTheme,
    openTrash,
    openShortcuts,
  });
  const sidebar = (
    <WorkspaceSidebarSlot
      activeArea={activeArea}
      contentLayout={contentLayout}
      documentTitle={documentTitle}
      settingsHref={settingsHref}
      sidebarContext={sidebarContext}
      activeTag={activeTag}
      tagsApi={tagsApi}
      api={api}
      accountScope={accountScope}
      currentDocumentId={currentDocumentId}
      onOpenFromPanel={openFromPanel}
      onMoveDocument={onMoveDocument}
      onCreatePage={onCreatePage}
      createPageBusy={createPageBusy}
      createPageError={createPageError}
      navigate={navigate}
      openSearch={openSearch}
      openQuickCapture={openQuickCapture}
      openSettings={openSettings}
      openTrash={openTrash}
      openShortcuts={openShortcuts}
      dispatch={dispatch}
    />
  );
  const closeMore = (transferFocus = false) => {
    moreFocusTransfer.current = transferFocus;
    setMoreOpen(false);
  };
  const overlays = (
    <WorkspaceOverlays
      exportDocumentId={exportDocumentId}
      onCloseExport={() => setExportDocumentId(null)}
      moreTriggerElement={moreTrigger.current}
      beforeExport={beforeExport}
      exportDisabledReason={exportDisabledReason}
      exportApi={exportApi}
      htmlWorkspace={htmlWorkspace}
      onCloseHtml={closeHtmlWorkspace}
      htmlDocumentApi={htmlDocumentApi}
      queryClient={queryClient}
      router={router}
      searchMounted={searchMounted}
      searchOpen={searchOpen}
      searchInput={searchInput}
      onSearchInputChange={setSearchInput}
      onSearchQueryChange={onSearchQueryChange}
      onSearchOpenChange={setSearchOpen}
      onResetSearchSelection={resetSearchSelection}
      onMarkSearchSelection={markSearchSelection}
      accountScope={accountScope}
      api={api}
      tagsApi={tagsApi}
      searchApi={searchApi}
      paletteCommands={paletteCommands}
      createPageWithTitle={createPageWithTitle}
      onPeekDocument={peekController.openPeek}
      onNavigate={navigate}
      onOpenDocument={onOpenDocument}
      peekTarget={peekTarget}
      onClosePeek={closePeek}
      importOpen={importOpen}
      onCloseImport={() => setImportOpen(false)}
      importApi={importApi}
      trashApi={trashApi}
    />
  );
  const agentTrigger = (
    <Tooltip content="Agent" shortcut="⌘J">
      <IconButton
        variant="glass"
        size="lg"
        label={documentLayout ? '与 Agent 讨论这篇文章' : '打开 Agent 面板'}
        icon={<Sparkles size={18} aria-hidden="true" />}
        aria-expanded={layout.rightPanel === 'agent'}
        className={cn('size-9 max-md:size-11', layout.rightPanel === 'agent' && 'text-kb-amber')}
        onClick={() => dispatch({ type: 'togglePanel', panel: 'agent' })}
      />
    </Tooltip>
  );
  const agentToggleContext = useMemo(
    () =>
      contentLayout === 'settings' || contentLayout === 'agent' || navigationDisabled
        ? null
        : {
            open: layout.rightPanel === 'agent',
            toggle: () => dispatch({ type: 'togglePanel', panel: 'agent' }),
          },
    [contentLayout, navigationDisabled, layout.rightPanel, dispatch],
  );
  const rawCanvas =
    contentLayout === 'agent' ||
    contentLayout === 'blog' ||
    contentLayout === 'settings' ||
    (contentLayout === 'pending' && activeArea !== 'knowledge');
  const shell = (
    <WorkspaceAgentToggleContext.Provider value={agentToggleContext}>
      <EditorToolbarHost.Provider value={setToolbarBinding}>
        <TooltipProvider>
          {contentLayout === 'collection' && <title>收集箱</title>}
          <div ref={shellRef} className="min-h-0 text-kb-ink" data-content-layout={contentLayout}>
            <AppShell
              atmosphere={contentLayout === 'home' ? 'scenic' : 'quiet'}
              contentIdentity={
                contentLayout === 'pending' || documentLoading ? null : (currentDocumentId ?? contentLayout)
              }
              inlineSidebarButton={contentLayout === 'settings'}
              navigationDisabled={navigationDisabled}
              mobileNav={
                <MobileNav
                  active={searchOpen ? 'search' : activeArea}
                  onNavigate={href => {
                    void navigate(href);
                  }}
                  onSearch={openSearch}
                />
              }
              overlays={overlays}
              sidebar={sidebar}
              sidebarHandlesDrawerClose
              layout={layout}
              dispatch={dispatch}
              onMainScroll={
                documentLayout || contentLayout === 'home' ? scrollTop => setTopBarScrolled(scrollTop >= 48) : undefined
              }
              topBar={
                focusMode ||
                contentLayout === 'settings' ||
                (contentLayout === 'pending' && activeArea === 'settings') ? undefined : contentLayout === 'agent' ||
                  contentLayout === 'blog' ? (
                  pageTopBar
                ) : contentLayout === 'pending' && (activeArea === 'agent' || activeArea === 'blog') ? undefined : (
                  <WorkspaceTopBar
                    contentLayout={contentLayout}
                    documentLayout={documentLayout}
                    topBarScrolled={topBarScrolled}
                    api={api}
                    htmlDocumentApi={htmlDocumentApi}
                    accountScope={accountScope}
                    currentDocumentId={currentDocumentId}
                    documentTitle={documentTitle}
                    collectionTitle={collectionTitle}
                    documentLoading={documentLoading}
                    documentContent={documentContent}
                    hasDocumentContent={hasDocumentContent}
                    saveState={saveState}
                    focusMode={focusMode}
                    contextOpen={contextOpen}
                    agentTrigger={agentTrigger}
                    moreOpen={moreOpen}
                    onMoreOpenChange={setMoreOpen}
                    moreTrigger={moreTrigger}
                    moreFocusTransfer={moreFocusTransfer}
                    toolbarBinding={toolbarBinding}
                    onOpenFromPanel={openFromPanel}
                    onMoveDocument={onMoveDocument}
                    onHistory={() => {
                      selectContextTab('History');
                      expandContext();
                      requestAnimationFrame(() =>
                        shellRef.current
                          ?.querySelector<HTMLElement>('[data-tab=History] [role=tab][aria-selected=true]')
                          ?.focus({ preventScroll: true }),
                      );
                    }}
                    onExport={() => {
                      if (currentDocumentId) setExportDocumentId(currentDocumentId);
                    }}
                    onShortcuts={() => void navigate(utilityHref('shortcuts'))}
                    closeMore={closeMore}
                    setPageActionContainer={setPageActionContainer}
                    setTrashActionContainer={setTrashActionContainer}
                    dispatch={dispatch}
                  />
                )
              }
              rightPanelLabel={layout.rightPanel === 'agent' ? 'Agent' : '页面详情'}
              rightPanelOpen={rightPanelOpen}
              keepRightPanelMounted={hasMountedRightPanel}
              onCloseRightPanel={closePanel}
              rightPanel={
                hasMountedRightPanel ? (
                  <WorkspaceRightPanel
                    detailsMounted={detailsMounted}
                    contextOpen={contextOpen}
                    agentMounted={agentMounted}
                    agentOpen={agentOpen}
                    documentLayout={documentLayout}
                    documentLoading={documentLoading}
                    currentDocumentId={currentDocumentId}
                    documentTitle={documentTitle}
                    documentRevision={documentRevision}
                    documentContent={documentContent}
                    backlinks={backlinks}
                    referenceTargets={referenceTargets}
                    tagsApi={tagsApi}
                    history={history}
                    selectedContextTab={selectedContextTab}
                    onSelectContextTab={selectContextTab}
                    shellRef={shellRef}
                    onClosePanel={closePanel}
                    onSwitchToAgent={() => dispatch({ type: 'togglePanel', panel: 'agent' })}
                    onSwitchToDetails={() => dispatch({ type: 'togglePanel', panel: 'details' })}
                    onOpenFromPanel={openFromPanel}
                    agentSelection={agentSelection}
                    onSelectionConsumed={clearAgentSelection}
                    onOpenFullPage={href => void navigate(href, closePanel)}
                    beforeAgentApply={beforeAgentApply}
                    canInsertIntoDocument={canInsertIntoDocument}
                    onInsertToDocument={insertIntoDocument}
                    onCreatePageFromAnswer={createPageFromAnswer}
                    hasActiveSelection={hasActiveSelection}
                  />
                ) : null
              }
            >
              <WorkspaceDocumentCanvas
                focusMode={focusMode}
                htmlOpenError={htmlOpenError}
                saveStatus={saveStatus}
                saveStatusDescription={saveStatusDescription}
                onSaveStatusClick={onSaveStatusClick}
                rawCanvas={rawCanvas}
                contentLayout={contentLayout}
                documentLayout={documentLayout}
                readingWidth={readingWidth}
                readingFont={readingFont}
                currentDocumentId={currentDocumentId}
                documentTitle={documentTitle}
                documentLoading={documentLoading}
                documentPreparing={documentPreparing}
                documentEditingDisabled={documentEditingDisabled}
                documentContent={documentContent}
                referenceTargets={referenceTargets}
                backlinks={backlinks}
                tagsApi={tagsApi}
                shellRef={shellRef}
                toolbarBinding={toolbarBinding}
                rightPanelOpen={layout.rightPanel !== null}
                askAgentContextValue={askAgentContextValue}
                editor={editor}
                onDocumentTitleChange={onDocumentTitleChange}
                onDocumentTitleCompositionChange={onDocumentTitleCompositionChange}
                onOpenFromPanel={openFromPanel}
                onNavigate={navigate}
                onSelectContextTab={selectContextTab}
                onExpandContext={expandContext}
                onExitFocusMode={() => dispatch({ type: 'setFocusMode', active: false })}
              />
            </AppShell>
            {documentLayout && !documentLoading && (
              <Suspense fallback={null}>
                <WorkspacePageAction documentId={currentDocumentId} fallback={currentPageAction} />
              </Suspense>
            )}
          </div>
        </TooltipProvider>
      </EditorToolbarHost.Provider>
    </WorkspaceAgentToggleContext.Provider>
  );
  return (
    <PageActionSlotContext.Provider
      value={{
        container: pageActionContainer,
        destructiveContainer: trashActionContainer,
        onAction: () => {
          moreFocusTransfer.current = true;
          setMoreOpen(false);
        },
        returnFocus: () => moreTrigger.current?.focus({ preventScroll: true }),
      }}
    >
      <PeekDocumentContext.Provider value={peekController}>{shell}</PeekDocumentContext.Provider>
    </PageActionSlotContext.Provider>
  );
}
