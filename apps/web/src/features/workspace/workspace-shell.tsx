import { backendData } from '@dontskb/api-client';
import type { EditorDocument } from '@dontskb/editor';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Kbd } from '@dontskb/ui/kit/kbd';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { QueryClientContext } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { Check, Ellipsis, Maximize2, Minimize2, PanelRight, Sparkles } from 'lucide-react';
import {
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useBackendClient } from '../../app/providers';
import { useThemePreference } from '../../app/theme';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { useAccountId } from '../auth/account-scope';
import type { SaveStatus } from '../documents/editing/save-controller';
import { PeekDocumentContext, type PeekDocumentController } from '../documents/peek-document-context';
import type { ReferenceTargets } from '../documents/references/document-references';
import type { BacklinksState } from '../documents/references/use-backlinks';
import type { DocumentTagsApi } from '../documents/tags/use-document-tags';
import { type DocumentApi, useDocumentApi } from '../documents/use-document';
import { AskAgentContext } from '../editor/selection/ask-agent-context';
import { EditorToolbarHost, type ToolbarBinding } from '../editor/toolbars/format-toolbar';
import type { WorkspaceExportApi } from '../exports/export-api';
import type { WorkspaceImportApi } from '../imports/import-api';
import { FavoriteButton } from '../navigation/favorite-pages';
import type { DocumentSearchApi } from '../search/use-document-search';
import { AppShell } from '../shell/app-shell';
import type { PaletteCommand } from '../shell/command-palette';
import { MobileNav } from '../shell/mobile-nav';
import { PageActionSlotContext } from '../shell/page-action-slot';
import { ShellAccountMenu, ShellAgentPanel } from '../shell/shared-shell';
import { shellCommands } from '../shell/shell-commands';
import { useShellLayout } from '../shell/shell-layout-state';
import { type ShellArea, Sidebar } from '../shell/sidebar';
import { TopBar } from '../shell/top-bar';
import type { TrashApi } from '../trash/trash-api';
import { DocumentTitleInput } from './document-title-input';
import { DocumentBreadcrumbs } from './navigation/document-breadcrumbs';
import type { ContextTab } from './panels/context-panel';
import { useReadingFontPreference, useReadingWidthPreference } from './reading-preference';
import { useAgentDocumentBridge } from './use-agent-document-bridge';
import { useWorkspaceNavigation } from './use-workspace-navigation';
import { useWorkspaceShellKeyboard } from './use-workspace-shell-keyboard';
import { WorkspaceAgentToggleContext } from './workspace-agent-toggle';
import { WorkspaceOverlays } from './workspace-overlays';

const ReferencesSummary = lazy(() =>
  import('../documents/references/references-summary').then(m => ({ default: m.ReferencesSummary })),
);
const FloatingEdgeToc = lazy(() => import('./panels/floating-edge-toc').then(m => ({ default: m.FloatingEdgeToc })));
const KnowledgeSidebar = lazy(() => import('../shell/knowledge-sidebar').then(m => ({ default: m.KnowledgeSidebar })));
const DocumentPageMoreMenu = lazy(() =>
  import('./document-page-more-menu').then(m => ({ default: m.DocumentPageMoreMenu })),
);
const ContextPanel = lazy(() =>
  import('./workspace-content-regions').then(m => ({ default: m.WorkspaceContextPanel })),
);
const WorkspacePageAction = lazy(() =>
  import('./workspace-content-regions').then(m => ({ default: m.WorkspacePageAction })),
);

function PopoverLazyFocus({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const popover = ref.current?.closest<HTMLElement>('[data-slot="popover-content"]');
    if (popover && document.activeElement === popover) {
      popover
        .querySelector<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), [tabindex]:not([tabindex="-1"])',
        )
        ?.focus({ preventScroll: true });
    }
  }, []);
  return <div ref={ref}>{children}</div>;
}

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
  const backendClient = useBackendClient();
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
  const activeArea: ShellArea =
    contentLayout === 'agent'
      ? 'agent'
      : contentLayout === 'collection'
        ? 'captures'
        : contentLayout === 'blog'
          ? 'blog'
          : contentLayout === 'settings'
            ? 'settings'
            : contentLayout === 'pending'
              ? (pendingArea ?? 'knowledge')
              : 'knowledge';
  const agentPanelEnabled = contentLayout !== 'settings' && contentLayout !== 'agent' && !navigationDisabled;
  const focusMode = documentLayout && Boolean(layout.focusMode);
  const contextOpen = documentLayout && !focusMode && layout.rightPanel === 'details';
  const agentOpen = agentPanelEnabled && !focusMode && layout.rightPanel === 'agent';
  const [topBarScrolled, setTopBarScrolled] = useState(false);
  const [peekTarget, setPeekTarget] = useState<{ documentId: string; blockId?: string | undefined } | null>(null);
  const peekController = useMemo<PeekDocumentController>(
    () => ({
      openPeek: (documentId, blockId) => {
        if (!documentId) return;
        setPeekTarget({ documentId, blockId });
      },
    }),
    [],
  );
  const [htmlWorkspace, setHtmlWorkspace] = useState<string | null>(null);
  const [htmlOpenError, setHtmlOpenError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState(searchQuery ?? '');
  const [searchMounted, setSearchMounted] = useState(searchQuery !== undefined);
  const searchSelection = useRef(false);
  const [searchOpen, setSearchOpen] = useState(searchQuery !== undefined);
  const [localContextTab, setLocalContextTab] = useState<ContextTab>('Outline');
  const [toolbarBinding, setToolbarBinding] = useState<ToolbarBinding | null>(null);
  const accountId = useAccountId();
  const accountScope = accountId ?? workspaceId;
  const [visitedRightPanels, setVisitedRightPanels] = useState<{ details: boolean; agent: boolean }>({
    details: false,
    agent: false,
  });
  const previousAccountScopeRef = useRef(accountScope);
  const accountScopeChanged = previousAccountScopeRef.current !== accountScope;
  const effectiveVisitedPanels = accountScopeChanged ? { details: false, agent: false } : visitedRightPanels;
  const detailsMounted = documentLayout && (contextOpen || effectiveVisitedPanels.details);
  const agentMounted = agentPanelEnabled && (agentOpen || effectiveVisitedPanels.agent);
  const rightPanelOpen = contextOpen || agentOpen;
  const hasMountedRightPanel = detailsMounted || agentMounted;
  useEffect(() => {
    const scopeChanged = previousAccountScopeRef.current !== accountScope;
    previousAccountScopeRef.current = accountScope;
    setVisitedRightPanels(prev => {
      const base = scopeChanged ? { details: false, agent: false } : prev;
      const nextDetails = documentLayout ? base.details || contextOpen : false;
      const nextAgent = agentPanelEnabled ? base.agent || agentOpen : false;
      if (base.details === nextDetails && base.agent === nextAgent && !scopeChanged) return prev;
      return { details: nextDetails, agent: nextAgent };
    });
  }, [accountScope, documentLayout, agentPanelEnabled, contextOpen, agentOpen]);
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
  const openSearch = () => {
    if (navigationDisabled) return;
    setSearchMounted(true);
    setSearchOpen(true);
  };
  useEffect(() => {
    dispatch({ type: 'setDrawer', open: false });
    setTopBarScrolled(false);
  }, [currentDocumentId, contentLayout, dispatch]);
  useEffect(() => {
    if (!documentLayout && layout.focusMode) {
      dispatch({ type: 'setFocusMode', active: false });
    }
  }, [documentLayout, layout.focusMode, dispatch]);
  useEffect(() => {
    setSearchInput(searchQuery ?? '');
    if (searchQuery !== undefined) {
      setSearchMounted(true);
      setSearchOpen(true);
    }
  }, [searchQuery]);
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
  const createHtml =
    router && queryClient
      ? () => {
          const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          void (async () => {
            try {
              if (beforeWorkspaceNavigation && !(await beforeWorkspaceNavigation())) return false;
              const [{ rememberHtmlDialogTrigger }, resolvedAccountId] = await Promise.all([
                import('../html/html-dialog'),
                accountId
                  ? Promise.resolve(accountId)
                  : backendClient.GET('/api/v1/auth/me').then(authResult => backendData(authResult).id),
              ]);
              if (trigger) rememberHtmlDialogTrigger(trigger);
              setHtmlOpenError(null);
              setHtmlWorkspace(resolvedAccountId);
            } catch {
              setHtmlOpenError('无法打开 HTML，请重试。');
            }
          })();
        }
      : undefined;
  const focusedCreation = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (
      !currentDocumentId ||
      focusedCreation.current === currentDocumentId ||
      documentLoading ||
      documentPreparing ||
      documentEditingDisabled ||
      onDocumentTitleChange === undefined ||
      documentRevision !== 1 ||
      documentTitle !== '未命名页面'
    )
      return;
    const title = shellRef.current?.querySelector<HTMLTextAreaElement>('.document-title-input');
    if (title) {
      focusedCreation.current = currentDocumentId;
      title.focus({ preventScroll: true });
    }
  }, [
    currentDocumentId,
    documentLoading,
    documentPreparing,
    documentEditingDisabled,
    onDocumentTitleChange,
    documentRevision,
    documentTitle,
  ]);
  const saveLabel = {
    saved: '已保存',
    dirty: '保存中…',
    saving: '保存中…',
    offline: '尚未同步',
    conflict: '冲突',
    'storage-error': '保存失败',
  }[saveStatus];
  const saveState = (
    <Tooltip content={saveStatusDescription ?? (saveStatus === 'saved' ? '修改已保存到服务器' : saveLabel)}>
      <span
        aria-label="保存状态"
        aria-live="polite"
        data-save-status={saveStatus}
        className="inline-flex items-center gap-1.5"
      >
        {saveStatus === 'offline' || saveStatus === 'conflict' || saveStatus === 'storage-error' ? (
          <Badge tone={saveStatus === 'storage-error' ? 'danger' : 'warning'}>
            {(saveStatus === 'conflict' || saveStatus === 'offline') && onSaveStatusClick ? (
              <button
                type="button"
                className="cursor-pointer border-0 bg-transparent p-0 text-inherit hover:underline"
                onClick={onSaveStatusClick}
              >
                {saveLabel}
              </button>
            ) : (
              saveLabel
            )}
          </Badge>
        ) : (
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[12px] leading-none font-medium transition-colors',
              saveStatus === 'saved' ? 'text-kb-ink-2' : 'bg-kb-accent-soft/75 text-kb-accent-fg',
            )}
          >
            {saveStatus === 'saved' ? (
              <Check aria-hidden="true" className="size-3.5 shrink-0 text-kb-success/85" />
            ) : saveStatus === 'saving' ? (
              <Spinner className="size-3.5 shrink-0 text-kb-amber" />
            ) : (
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rounded-full bg-kb-amber motion-safe:animate-pulse"
              />
            )}
            <span className="max-sm:sr-only">{saveLabel}</span>
          </span>
        )}
        {saveStatus === 'storage-error' && onSaveStatusClick && (
          <Button size="sm" variant="ghost" onClick={onSaveStatusClick}>
            重试
          </Button>
        )}
      </span>
    </Tooltip>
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
  const paletteCommands: PaletteCommand[] = [
    ...(createHtml ? [{ id: 'open-html', label: '打开 HTML 文件', group: '创建' as const, run: createHtml }] : []),
    ...(onCreatePage
      ? [{ id: 'create', label: '新建页面', group: '创建' as const, shortcut: '⌘⌥N', run: () => onCreatePage(null) }]
      : []),
    {
      id: 'import',
      label: '导入 Markdown',
      group: '创建',
      run: () => {
        void (async () => {
          if (!beforeWorkspaceNavigation || (await beforeWorkspaceNavigation())) setImportOpen(true);
        })();
      },
    },
    {
      id: 'all-docs',
      label: '全部文档',
      group: '前往',
      keywords: ['文档列表', '标签', 'all docs'],
      run: () => {
        void navigate('/all-docs');
      },
    },
    ...shellCommands({
      settingsHref,
      theme,
      changeTheme,
      navigate: href => {
        void navigate(href);
      },
      openTrash,
      openShortcuts,
    }),
  ];
  const sidebar = (
    <div data-shell-sidebar className="h-full min-h-0">
      <Sidebar
        active={activeArea}
        homeActive={
          contentLayout === 'home' ||
          (contentLayout === 'pending' && activeArea === 'knowledge' && documentTitle === '首页')
        }
        settingsHref={settingsHref}
        onNavigate={href => {
          void navigate(href);
        }}
        onOpenCommandPalette={openSearch}
        onQuickCapture={openQuickCapture}
        onToggleCollapsed={() => dispatch({ type: 'toggleSidebar' })}
        account={
          <ShellAccountMenu
            onSettings={() => openSettings(settingsHref)}
            onOpenTrash={openTrash}
            onOpenShortcuts={openShortcuts}
          />
        }
        context={
          (contentLayout === 'collection' || contentLayout === 'agent') && sidebarContext != null ? (
            typeof sidebarContext === 'function' ? (
              sidebarContext(() => dispatch({ type: 'setDrawer', open: false }))
            ) : (
              sidebarContext
            )
          ) : activeArea === 'knowledge' && sidebarContext !== null ? (
            <Suspense
              fallback={
                <div aria-hidden="true" className="space-y-2 px-1.5 py-1">
                  <Skeleton className="h-8 w-full rounded-full bg-kb-well" />
                  <Skeleton className="h-5 w-12 rounded-full bg-kb-well" />
                  {[82, 68, 90, 60].map((width, index) => (
                    <div key={index} className={index === 1 ? 'flex h-7 items-center pl-4' : 'flex h-7 items-center'}>
                      <Skeleton className="h-3 rounded-full bg-kb-well" style={{ width: `${width}%` }} />
                    </div>
                  ))}
                </div>
              }
            >
              <KnowledgeSidebar
                isHome={contentLayout === 'home'}
                isAllDocs={contentLayout === 'all-docs'}
                activeTag={activeTag}
                tagsApi={tagsApi}
                onNavigate={href => {
                  void navigate(href);
                }}
                api={api}
                workspaceId={accountScope}
                currentDocumentId={currentDocumentId}
                onOpenDocument={openFromPanel}
                onMoveDocument={onMoveDocument}
                onCreatePage={onCreatePage}
                createPageBusy={createPageBusy}
                createPageError={createPageError}
              />
            </Suspense>
          ) : null
        }
      />
    </div>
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
      onCloseHtml={() => setHtmlWorkspace(null)}
      htmlDocumentApi={htmlDocumentApi}
      queryClient={queryClient}
      router={router}
      searchMounted={searchMounted}
      searchOpen={searchOpen}
      searchInput={searchInput}
      onSearchInputChange={setSearchInput}
      onSearchQueryChange={onSearchQueryChange}
      onSearchOpenChange={setSearchOpen}
      onResetSearchSelection={() => {
        const hadSelection = searchSelection.current;
        searchSelection.current = false;
        return hadSelection;
      }}
      onMarkSearchSelection={() => {
        searchSelection.current = true;
      }}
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
      onClosePeek={() => setPeekTarget(null)}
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
                  <TopBar
                    seamlessAtTop={documentLayout || contentLayout === 'home'}
                    hideTitleAtTop={contentLayout === 'home'}
                    scrolled={topBarScrolled}
                    title={
                      documentLayout ? (
                        <div className="flex min-w-0 items-center gap-0.5 text-kb-fg sm:gap-1">
                          <DocumentBreadcrumbs
                            api={api}
                            currentId={currentDocumentId}
                            workspaceId={accountScope}
                            onOpen={openFromPanel}
                          />
                          <span className="min-w-0 flex-1 truncate font-medium">{documentTitle || '未命名页面'}</span>
                        </div>
                      ) : contentLayout === 'home' ? (
                        '首页'
                      ) : contentLayout === 'all-docs' ? (
                        '全部文档'
                      ) : contentLayout === 'collection' ? (
                        collectionTitle
                      ) : (
                        documentTitle || ''
                      )
                    }
                    status={documentLayout && !documentLoading ? saveState : undefined}
                    actions={
                      documentLayout ? (
                        <>
                          {accountScope &&
                            currentDocumentId &&
                            (documentLoading || (hasDocumentContent ?? documentContent !== undefined)) && (
                              <div className="hidden md:block">
                                <FavoriteButton
                                  workspaceId={accountScope}
                                  documentId={currentDocumentId}
                                  disabled={documentLoading}
                                />
                              </div>
                            )}
                          <div className="hidden md:block">
                            <Tooltip content="专注模式" shortcut="⌘⇧F">
                              <IconButton
                                variant="glass"
                                size="lg"
                                className="size-9"
                                label="进入专注模式"
                                icon={<Maximize2 size={17} aria-hidden="true" />}
                                aria-pressed={focusMode}
                                onClick={() => dispatch({ type: 'toggleFocusMode' })}
                              />
                            </Tooltip>
                          </div>
                          {agentTrigger}
                          <div className="hidden md:block">
                            <Tooltip content="详情" shortcut="⌘⇧I">
                              <IconButton
                                variant="glass"
                                size="lg"
                                label={contextOpen ? '收起页面详情' : '展开页面详情'}
                                icon={<PanelRight size={17} aria-hidden="true" />}
                                aria-expanded={contextOpen}
                                className={cn('size-9', contextOpen && 'text-kb-amber')}
                                onClick={() => dispatch({ type: 'togglePanel', panel: 'details' })}
                              />
                            </Tooltip>
                          </div>
                          <Popover
                            modal
                            open={moreOpen}
                            onOpenChange={open => {
                              if (!toolbarBinding?.isComposing()) setMoreOpen(open);
                            }}
                          >
                            <PopoverTrigger asChild>
                              <IconButton
                                ref={moreTrigger}
                                variant="glass"
                                size="lg"
                                className="size-9 max-md:size-11"
                                label="更多页面操作"
                                icon={<Ellipsis size={18} aria-hidden="true" />}
                                disabled={documentLoading}
                              />
                            </PopoverTrigger>
                            <PopoverContent
                              aria-label="更多页面操作"
                              align="end"
                              className="w-60 p-1.5"
                              onKeyDownCapture={event => {
                                if (isImeComposing(event) || toolbarBinding?.isComposing()) {
                                  event.preventDefault();
                                  event.stopPropagation();
                                }
                              }}
                              onCloseAutoFocus={event => {
                                if (moreFocusTransfer.current) {
                                  event.preventDefault();
                                  moreFocusTransfer.current = false;
                                }
                              }}
                              onEscapeKeyDown={event => {
                                if (
                                  isImeComposing(event) ||
                                  (event.target instanceof Element &&
                                    event.target.closest('[role="dialog"]')?.getAttribute('data-slot') !==
                                      'popover-content')
                                )
                                  event.preventDefault();
                              }}
                            >
                              <Suspense fallback={<LoadingPlaceholder compact label="正在打开页面操作…" />}>
                                <PopoverLazyFocus>
                                  <DocumentPageMoreMenu
                                    documentId={currentDocumentId}
                                    api={htmlDocumentApi}
                                    workspaceId={accountScope}
                                    onMoveDocument={onMoveDocument}
                                    binding={toolbarBinding}
                                    onHistory={() => {
                                      selectContextTab('History');
                                      expandContext();
                                      requestAnimationFrame(() =>
                                        shellRef.current
                                          ?.querySelector<HTMLElement>(
                                            '[data-tab=History] [role=tab][aria-selected=true]',
                                          )
                                          ?.focus({ preventScroll: true }),
                                      );
                                    }}
                                    onExport={() => {
                                      if (currentDocumentId) setExportDocumentId(currentDocumentId);
                                    }}
                                    onShortcuts={() => void navigate(utilityHref('shortcuts'))}
                                    close={closeMore}
                                    publishContainer={setPageActionContainer}
                                    trashContainer={setTrashActionContainer}
                                    mobileActions={
                                      <div className="flex items-center gap-2 md:hidden">
                                        {accountScope && currentDocumentId && (
                                          <FavoriteButton
                                            workspaceId={accountScope}
                                            documentId={currentDocumentId}
                                            disabled={documentLoading}
                                          />
                                        )}
                                        <IconButton
                                          label="页面详情"
                                          icon={<PanelRight size={17} aria-hidden="true" />}
                                          onClick={() => {
                                            moreFocusTransfer.current = true;
                                            setMoreOpen(false);
                                            dispatch({ type: 'togglePanel', panel: 'details' });
                                          }}
                                        />
                                      </div>
                                    }
                                  />
                                </PopoverLazyFocus>
                              </Suspense>
                            </PopoverContent>
                          </Popover>
                        </>
                      ) : contentLayout === 'home' || contentLayout === 'all-docs' || contentLayout === 'collection' ? (
                        agentTrigger
                      ) : undefined
                    }
                  />
                )
              }
              rightPanelLabel={layout.rightPanel === 'agent' ? 'Agent' : '页面详情'}
              rightPanelOpen={rightPanelOpen}
              keepRightPanelMounted={hasMountedRightPanel}
              onCloseRightPanel={closePanel}
              rightPanel={
                hasMountedRightPanel ? (
                  <>
                    {detailsMounted && (
                      <div
                        hidden={!contextOpen}
                        aria-hidden={!contextOpen || undefined}
                        inert={!contextOpen}
                        className={contextOpen ? 'flex h-full min-h-0 flex-1 flex-col' : 'hidden'}
                      >
                        <Suspense
                          fallback={
                            <div
                              role="status"
                              aria-label="正在载入页面详情"
                              aria-busy="true"
                              className="context-panel flex h-full min-h-0 flex-col bg-transparent"
                            >
                              <span className="sr-only">正在载入页面详情</span>
                              <div className="flex h-[50px] shrink-0 items-center justify-between border-b-[0.5px] border-kb-hairline px-4">
                                <Skeleton className="h-4 w-28 rounded-full" />
                                <Skeleton className="size-7 rounded-full bg-kb-well" />
                              </div>
                              <div className="flex gap-2 border-b-[0.5px] border-kb-hairline px-4 py-2.5">
                                {[36, 36, 52, 36, 36].map((width, index) => (
                                  <Skeleton key={index} className="h-6 rounded-full bg-kb-well" style={{ width }} />
                                ))}
                              </div>
                              <div className="space-y-3 p-4">
                                <Skeleton className="h-3.5 w-4/5 rounded-full" />
                                <Skeleton className="h-3.5 w-3/5 rounded-full bg-kb-well" />
                                <Skeleton className="h-3.5 w-11/12 rounded-full" />
                                <Skeleton className="h-3.5 w-2/3 rounded-full bg-kb-well" />
                              </div>
                            </div>
                          }
                        >
                          <ContextPanel
                            embedded
                            onCollapse={closePanel}
                            onSwitchToAgent={() => dispatch({ type: 'togglePanel', panel: 'agent' })}
                            editorRoot={shellRef}
                            documentLoading={documentLoading}
                            documentId={documentLoading ? undefined : currentDocumentId}
                            documentRevision={documentLoading ? undefined : documentRevision}
                            backlinks={backlinks}
                            referenceTargets={referenceTargets}
                            tagsApi={tagsApi}
                            onOpenDocument={openFromPanel}
                            content={documentContent}
                            history={history}
                            activeTab={selectedContextTab}
                            onActiveTabChange={selectContextTab}
                          />
                        </Suspense>
                      </div>
                    )}
                    {agentMounted && (
                      <div
                        hidden={!agentOpen}
                        aria-hidden={!agentOpen || undefined}
                        inert={!agentOpen}
                        className={agentOpen ? 'flex h-full min-h-0 flex-1 flex-col' : 'hidden'}
                      >
                        <ShellAgentPanel
                          visible
                          selection={agentSelection}
                          onSelectionConsumed={clearAgentSelection}
                          headerAccessory={
                            documentLayout ? (
                              <Tooltip content="切换到页面详情" shortcut="⌘⇧I">
                                <IconButton
                                  label="切换到页面详情"
                                  icon={<PanelRight aria-hidden />}
                                  onClick={() => dispatch({ type: 'togglePanel', panel: 'details' })}
                                />
                              </Tooltip>
                            ) : undefined
                          }
                          onOpenFullPage={href => void navigate(href, closePanel)}
                          currentDocument={
                            currentDocumentId && documentRevision
                              ? { id: currentDocumentId, title: documentTitle, revision: documentRevision }
                              : undefined
                          }
                          beforeConfirm={beforeAgentApply}
                          onInsertToDocument={canInsertIntoDocument ? insertIntoDocument : undefined}
                          onCreatePageFromAnswer={createPageFromAnswer}
                          hasActiveSelection={hasActiveSelection}
                          onClose={closePanel}
                        />
                      </div>
                    )}
                  </>
                ) : null
              }
            >
              {focusMode && (
                <div className="fixed top-3.5 right-4 z-30">
                  <Button
                    variant="glass"
                    size="sm"
                    type="button"
                    aria-label="退出专注模式"
                    onClick={() => dispatch({ type: 'setFocusMode', active: false })}
                    className="h-9 gap-1.5 rounded-full px-3.5 text-xs text-kb-ink-2 opacity-85 transition-opacity duration-200 hover:text-kb-ink hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Minimize2 size={13} aria-hidden="true" />
                    <span>退出专注</span>
                    <Kbd className="ml-0.5 text-[10px]">⌘⇧F</Kbd>
                  </Button>
                </div>
              )}
              {htmlOpenError && (
                <p role="alert" className="px-6 text-kb-danger">
                  {htmlOpenError}
                </p>
              )}
              {saveStatusDescription && ['offline', 'conflict', 'storage-error'].includes(saveStatus) && (
                <div role="status" className="flex items-center gap-2 px-6 py-2 text-kb-warning">
                  <span>{saveStatusDescription}</span>
                  {onSaveStatusClick && (
                    <Button variant="ghost" size="sm" onClick={onSaveStatusClick}>
                      {saveStatus === 'conflict' ? '处理冲突' : '重试保存'}
                    </Button>
                  )}
                </div>
              )}
              {rawCanvas ? (
                editor
              ) : (
                <article
                  className={
                    contentLayout === 'home'
                      ? 'workspace-home-canvas mx-auto w-full min-w-0 max-w-[1280px]'
                      : contentLayout === 'all-docs'
                        ? 'workspace-all-docs-canvas mx-auto w-full min-w-0 max-w-[1280px]'
                        : contentLayout === 'collection'
                          ? 'collection-canvas mx-auto my-6 w-full min-w-0 max-w-[1440px] px-6 has-[.inbox-workspace]:my-0 has-[.inbox-workspace]:flex has-[.inbox-workspace]:max-w-none has-[.inbox-workspace]:flex-1 has-[.inbox-workspace]:flex-col has-[.inbox-workspace]:px-0 [&>.editor-slot:has(.inbox-workspace)]:flex [&>.editor-slot:has(.inbox-workspace)]:flex-1 [&>.editor-slot:has(.inbox-workspace)]:flex-col'
                          : cn(
                              'writing-canvas kb-reading-sheet box-border mx-auto mt-0.5 sm:mt-1 mb-10 w-[calc(100%-16px)] sm:w-[calc(100%-32px)] min-w-0 rounded-kb-panel sm:rounded-kb-hero-panel px-5 py-6 md:px-12 md:py-10',
                              readingWidth === 'wide' ? 'max-w-[1040px]' : 'max-w-[780px]',
                            )
                  }
                  data-reading-width={readingWidth}
                  data-reading-font={readingFont}
                  data-document-id={currentDocumentId}
                  tabIndex={-1}
                >
                  {contentLayout === 'document' && (
                    <DocumentTitleInput
                      title={documentTitle}
                      documentId={currentDocumentId}
                      disabled={documentLoading || documentEditingDisabled || onDocumentTitleChange === undefined}
                      onCompositionChange={composing => {
                        onDocumentTitleCompositionChange?.(composing);
                      }}
                      onEnter={() => {
                        shellRef.current
                          ?.querySelector<HTMLElement>('.editor-slot [contenteditable="true"][role="textbox"]')
                          ?.focus();
                        if (toolbarBinding?.editor.isEditable) toolbarBinding.editor.commands.focus('start');
                      }}
                      onChange={onDocumentTitleChange}
                    />
                  )}
                  {currentDocumentId &&
                    contentLayout === 'document' &&
                    (documentLoading ? (
                      <div aria-hidden="true" className="mb-[22px] flex min-h-5 items-center gap-3">
                        <Skeleton className="h-3.5 w-14 rounded-full bg-kb-subtle" />
                      </div>
                    ) : (
                      <Suspense
                        fallback={
                          <div aria-hidden="true" className="mb-[22px] flex min-h-5 items-center gap-3">
                            <Skeleton className="h-3.5 w-14 rounded-full bg-kb-subtle" />
                          </div>
                        }
                      >
                        <ReferencesSummary
                          documentId={currentDocumentId}
                          content={documentContent}
                          targets={referenceTargets}
                          backlinks={backlinks}
                          tagsApi={tagsApi}
                          showTags
                          onOpenTag={tag => void navigate(`/all-docs?tag=${encodeURIComponent(tag)}`)}
                          onOpen={tab => {
                            selectContextTab(tab);
                            expandContext();
                          }}
                        />
                      </Suspense>
                    ))}
                  <div
                    aria-busy={documentLoading || documentPreparing}
                    className="editor-slot md:max-[1180px]:has-[.document-editor[data-editable=true]]:pl-9 min-h-64 text-base leading-[1.8] text-kb-fg"
                  >
                    <AskAgentContext.Provider value={askAgentContextValue}>{editor}</AskAgentContext.Provider>
                  </div>
                </article>
              )}
              {documentLayout && !documentLoading && (focusMode || layout.rightPanel === null) && (
                <Suspense fallback={null}>
                  <FloatingEdgeToc
                    documentId={currentDocumentId}
                    content={documentContent}
                    editorRoot={shellRef}
                    onOpen={openFromPanel}
                  />
                </Suspense>
              )}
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
