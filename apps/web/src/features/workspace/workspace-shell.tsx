import { backendData } from '@dontskb/api-client';
import type { EditorDocument } from '@dontskb/editor';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { QueryClientContext } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { Ellipsis, Info, Sparkles } from 'lucide-react';
import { type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { personalAgentEnabled } from '../../app/capabilities';
import { useBackendClient } from '../../app/providers';
import { useThemePreference } from '../../app/theme';
import { getPlatform } from '../../platform/runtime';
import { useAccountId } from '../auth/account-scope';
import { useAccountProfile } from '../auth/use-account-profile';
import type { ReferenceTargets } from '../documents/document-references';
import { ReferencesSummary } from '../documents/references-summary';
import type { SaveStatus } from '../documents/save-controller';
import type { BacklinksState } from '../documents/use-backlinks';
import type { DocumentApi } from '../documents/use-document';
import { useDocumentApi } from '../documents/use-document';
import type { DocumentTagsApi } from '../documents/use-document-tags';
import { AskAgentContext } from '../editor/ask-agent-context';
import { EditorToolbarHost, type ToolbarBinding } from '../editor/format-toolbar';
import type { WorkspaceExportApi } from '../exports/export-api';
import { ExportDialog } from '../exports/export-dialog';
import { rememberHtmlDialogTrigger } from '../html/html-dialog';
import { HtmlPageDialog } from '../html/html-page-dialog';
import type { WorkspaceImportApi } from '../imports/import-api';
import { ImportDialog } from '../imports/import-dialog';
import { FavoriteButton } from '../navigation/favorite-pages';
import { AgentPanel } from '../personal-agent/agent-panel';
import type { AgentSelection } from '../personal-agent/agent-conversation';
import type { DocumentSearchApi } from '../search/use-document-search';
import { AccountMenu } from '../shell/account-menu';
import { AppShell, type AppShellProps } from '../shell/app-shell';
import { type CollectionPanelRequest, CollectionPanelSlotContext } from '../shell/collection-panel-slot';
import { CommandPalette, type PaletteCommand } from '../shell/command-palette';
import { KnowledgeSidebar } from '../shell/knowledge-sidebar';
import { MobileNav } from '../shell/mobile-nav';
import { PageActionSlotContext } from '../shell/page-action-slot';
import { useShellLayout } from '../shell/shell-layout-state';
import { Sidebar } from '../shell/sidebar';
import { TopBar } from '../shell/top-bar';
import { useShellShortcuts } from '../shell/use-shell-shortcuts';
import { DocumentUndoNotice } from '../trash/document-undo-notice';
import type { TrashApi } from '../trash/trash-api';
import { type ContextTab } from './context-panel';
import { DocumentBreadcrumbs } from './document-breadcrumbs';
import { DocumentPageMoreMenu } from './document-page-more-menu';
import { DocumentTitleInput } from './document-title-input';
import { readingWidthWillChangeEvent, useReadingFontPreference, useReadingWidthPreference } from './reading-preference';
import { WorkspaceContextPanel as ContextPanel, WorkspacePageAction } from './workspace-content-regions';
import '../../styles/base.css';

export interface WorkspaceShellProps {
  editor: ReactNode;
  sidebarContext?: ReactNode;
  pageTopBar?: ReactNode;
  collectionTitle?: string;
  contentLayout?: 'document' | 'collection' | 'home' | 'settings' | 'agent';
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
}
const readingReturnAnchorKey = 'dontskb:reading-return-anchor';
export function WorkspaceShell({
  editor,
  sidebarContext,
  pageTopBar,
  collectionTitle = '收集箱',
  contentLayout = 'document',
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
  onOpenDocument,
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
  importApi,
  exportApi,
  beforeExport,
  exportDisabledReason,
}: WorkspaceShellProps) {
  const [layout, dispatch] = useShellLayout();
  const [agentSelection, setAgentSelection] = useState<AgentSelection>();
  const [collectionPanel, setCollectionPanel] = useState<CollectionPanelRequest | null>(null);
  const [collectionContainer] = useState(() => {
    const container = globalThis.document?.createElement('div') ?? null;
    if (container) container.className = 'flex h-full min-h-0 flex-col';
    return container;
  });
  const mountCollectionPanel = useCallback(
    (container: HTMLDivElement | null) => {
      if (container && collectionContainer) container.appendChild(collectionContainer);
    },
    [collectionContainer],
  );
  const openCollectionPanel = useCallback(
    (request: CollectionPanelRequest) => {
      setCollectionPanel(request);
      dispatch({ type: 'closePanel' });
    },
    [dispatch],
  );
  const closeCollectionPanel = useCallback(() => setCollectionPanel(null), []);
  const collectionPanelProps: Partial<AppShellProps> =
    contentLayout === 'collection' && layout.rightPanel !== 'agent'
      ? {
          rightPanel: <div ref={mountCollectionPanel} className="flex h-full min-h-0 flex-col" />,
          rightPanelOpen: collectionPanel !== null,
          rightPanelLabel: collectionPanel?.label ?? '收集详情',
          onCloseRightPanel: () => collectionPanel?.onClose(),
        }
      : {};
  const backendClient = useBackendClient();
  const queryClient = useContext(QueryClientContext);
  const htmlDocumentApi = useDocumentApi(api);
  const router = useRouter({ warn: false });
  const shellRef = useRef<HTMLDivElement>(null);
  const agentEnabled = personalAgentEnabled();
  const [theme, changeTheme] = useThemePreference();
  const [importOpen, setImportOpen] = useState(false);
  const [exportDocumentId, setExportDocumentId] = useState<string | null>(null);
  const [trashActionContainer, setTrashActionContainer] = useState<HTMLDivElement | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [pageActionContainer, setPageActionContainer] = useState<HTMLDivElement | null>(null);
  const moreTrigger = useRef<HTMLButtonElement>(null);
  const moreFocusTransfer = useRef(false);
  const documentLayout = contentLayout === 'document';
  const contextOpen = documentLayout && layout.rightPanel === 'details';
  const [htmlWorkspace, setHtmlWorkspace] = useState<string | null>(null);
  const [htmlOpenError, setHtmlOpenError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState(searchQuery ?? '');
  const [searchMounted, setSearchMounted] = useState(searchQuery !== undefined);
  const searchSelection = useRef(false);
  const [searchOpen, setSearchOpen] = useState(searchQuery !== undefined);
  const [localContextTab, setLocalContextTab] = useState<ContextTab>('Outline');
  const [toolbarBinding, setToolbarBinding] = useState<ToolbarBinding | null>(null);
  const accountId = useAccountId();
  const account = useAccountProfile();
  const accountScope = accountId ?? workspaceId;
  const [readingWidth] = useReadingWidthPreference();
  const [readingFont] = useReadingFontPreference();
  const nativeMobile = getPlatform().kind === 'mobile';
  const workspaceNavigationPending = useRef(false);
  const pendingWidthAnchor = useRef<{ blockId?: string; offset: number; scrollY: number } | null>(null);
  const selectedContextTab = activeContextTab ?? localContextTab;
  const selectContextTab = (tab: ContextTab) => {
    setLocalContextTab(tab);
    onActiveContextTabChange?.(tab);
  };
  const expandContext = () => {
    if (!contextOpen) dispatch({ type: 'togglePanel', panel: 'details' });
  };
  const closePanel = () => dispatch({ type: 'closePanel' });
  const toggleRightPanel = (panel: 'details' | 'agent') => {
    dispatch({ type: 'setDrawer', open: false });
    dispatch({ type: 'togglePanel', panel });
  };
  const openSearch = () => {
    setSearchMounted(true);
    setSearchOpen(true);
  };
  const utilityHref = (section: 'trash' | 'shortcuts') => {
    const query = new URLSearchParams({ section, returnTo: window.location.pathname });
    return `/settings?${query}`;
  };
  const openShortcuts = () => void navigate(utilityHref('shortcuts'));
  const openTrash = () => void navigate(utilityHref('trash'));
  useEffect(() => {
    dispatch({ type: 'setDrawer', open: false });
  }, [currentDocumentId]);
  useEffect(() => {
    setSearchInput(searchQuery ?? '');
    if (searchQuery !== undefined) {
      setSearchMounted(true);
      setSearchOpen(true);
    }
  }, [searchQuery]);
  useShellShortcuts({
    onCommandPalette: openSearch,
    onShortcutHelp: () => {
      if (!document.querySelector('[role="dialog"], dialog[open]')) openShortcuts();
    },
    onToggleSidebar: () => dispatch({ type: 'toggleSidebar' }),
    ...(documentLayout ? { onDetails: () => toggleRightPanel('details') } : {}),
    ...(agentEnabled && contentLayout !== 'settings' ? { onAgent: () => toggleRightPanel('agent') } : {}),
  });
  const captureScrollAnchor = useCallback(() => {
    const main = shellRef.current?.querySelector<HTMLElement>('main');
    const top = shellRef.current?.querySelector<HTMLElement>('header')?.getBoundingClientRect().bottom ?? 0;
    const anchor = main
      ? [...main.querySelectorAll<HTMLElement>('.document-editor-content [data-blockid]')].find(
          block => block.getBoundingClientRect().bottom > top,
        )
      : undefined;
    return {
      ...(anchor?.dataset.blockid ? { blockId: anchor.dataset.blockid } : {}),
      offset: anchor?.getBoundingClientRect().top ?? top,
      scrollY: main?.scrollTop ?? 0,
    };
  }, []);
  const restoreScrollAnchor = useCallback((anchor: { blockId?: string; offset: number; scrollY: number }) => {
    const main = shellRef.current?.querySelector<HTMLElement>('main');
    const restored = anchor.blockId
      ? main?.querySelector<HTMLElement>(`[data-blockid="${CSS.escape(anchor.blockId)}"]`)
      : undefined;
    if (restored) main?.scrollBy?.(0, restored.getBoundingClientRect().top - anchor.offset);
    else main?.scrollTo?.({ top: anchor.scrollY, behavior: 'instant' });
  }, []);
  useEffect(() => {
    const remember = () => {
      pendingWidthAnchor.current = captureScrollAnchor();
    };
    window.addEventListener(readingWidthWillChangeEvent, remember);
    return () => window.removeEventListener(readingWidthWillChangeEvent, remember);
  }, [captureScrollAnchor]);
  useLayoutEffect(() => {
    const anchor = pendingWidthAnchor.current;
    if (!anchor) return;
    pendingWidthAnchor.current = null;
    restoreScrollAnchor(anchor);
  }, [readingWidth, readingFont, restoreScrollAnchor]);
  useLayoutEffect(() => {
    if (!currentDocumentId) return;
    const raw = globalThis.sessionStorage?.getItem(readingReturnAnchorKey);
    if (!raw) return;
    try {
      const saved = JSON.parse(raw) as {
        documentId: string;
        blockId?: string;
        offset: number;
        scrollY: number;
      };
      if (saved.documentId !== currentDocumentId) return;
      globalThis.sessionStorage?.removeItem(readingReturnAnchorKey);
      requestAnimationFrame(() => restoreScrollAnchor(saved));
    } catch {
      globalThis.sessionStorage?.removeItem(readingReturnAnchorKey);
    }
  }, [currentDocumentId, restoreScrollAnchor]);
  const navigate = async (href: string) => {
    if (workspaceNavigationPending.current) return false;
    workspaceNavigationPending.current = true;
    try {
      if (beforeWorkspaceNavigation && !(await beforeWorkspaceNavigation())) return false;
      if (href.startsWith('/settings') && currentDocumentId) {
        globalThis.sessionStorage?.setItem(
          readingReturnAnchorKey,
          JSON.stringify({ documentId: currentDocumentId, ...captureScrollAnchor() }),
        );
      }
      if (!router) return false;
      if (href === '/') await router.navigate({ to: '/', search: nativeMobile ? { home: 'knowledge' } : {} });
      else if (href === '/captures') await router.navigate({ to: '/captures' });
      else if (href === '/agent') await router.navigate({ to: '/agent' });
      else if (href === '/settings')
        await router.navigate({ to: '/settings', search: { returnTo: window.location.pathname } });
      else await router.navigate({ href });
      dispatch({ type: 'setDrawer', open: false });
      return true;
    } catch {
      // A failed departure checkpoint keeps the document mounted.
      return false;
    } finally {
      workspaceNavigationPending.current = false;
    }
  };
  const openSettings = (href = '/settings') => {
    void navigate(href);
  };
  const openFromPanel =
    onOpenDocument === undefined
      ? undefined
      : async (id: string, blockId?: string) => {
          await onOpenDocument(id, blockId);
          dispatch({ type: 'setDrawer', open: false });
          if (!(window.matchMedia?.('(min-width: 1180px)').matches ?? true)) closePanel();
        };
  const createHtml =
    router && queryClient
      ? () => {
          if (document.activeElement instanceof HTMLElement) rememberHtmlDialogTrigger(document.activeElement);
          void (async () => {
            try {
              if (beforeWorkspaceNavigation && !(await beforeWorkspaceNavigation())) return false;
              const data = backendData(await backendClient.GET('/api/v1/auth/me'));
              setHtmlOpenError(null);
              setHtmlWorkspace(data.id);
            } catch {
              setHtmlOpenError('无法打开 HTML，请重试。');
            }
          })();
        }
      : undefined;
  useEffect(() => {
    const cycleRegions = (event: KeyboardEvent) => {
      if (
        event.key !== 'F6' ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        document.querySelector('[role="dialog"], dialog[open]')
      )
        return;
      const regions = Array.from(
        shellRef.current?.querySelectorAll<HTMLElement>('[data-shell-sidebar], main, [role="complementary"]') ?? [],
      ).filter(
        region =>
          !region.closest('[inert], [aria-hidden="true"]') &&
          !(region.matches('main') && region.closest('[role="complementary"]')),
      );
      const index = regions.findIndex(region => region.contains(document.activeElement));
      const next = regions[(index + (event.shiftKey ? -1 : 1) + regions.length) % regions.length];
      const target = next?.matches('main')
        ? (next.querySelector<HTMLElement>('.document-title-input:not(:disabled):not([readonly])') ??
          next.querySelector<HTMLElement>('.editor-slot [role="textbox"]:not([contenteditable="false"])') ??
          next.querySelector<HTMLElement>('article'))
        : (next?.querySelector<HTMLElement>('[aria-label="搜索或执行命令"]') ??
          next?.querySelector<HTMLElement>('button:not(:disabled), textarea:not(:disabled), [tabindex="0"]'));
      if (target) {
        event.preventDefault();
        target.focus({ preventScroll: true });
      }
    };
    window.addEventListener('keydown', cycleRegions);
    return () => window.removeEventListener('keydown', cycleRegions);
  }, []);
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
      <span aria-label="保存状态" aria-live="polite" className="inline-flex items-center gap-1 text-kb-fg-faint">
        {saveStatus === 'offline' || saveStatus === 'conflict' || saveStatus === 'storage-error' ? (
          <Badge tone={saveStatus === 'storage-error' ? 'danger' : 'warning'}>
            {saveStatus === 'conflict' && onSaveStatusClick ? (
              <button
                type="button"
                className="cursor-pointer border-0 bg-transparent p-0 text-inherit"
                onClick={onSaveStatusClick}
              >
                {saveLabel}
              </button>
            ) : (
              saveLabel
            )}
          </Badge>
        ) : (
          saveLabel
        )}
        {saveStatus === 'storage-error' && onSaveStatusClick && (
          <Button size="sm" variant="ghost" onClick={onSaveStatusClick}>
            重试
          </Button>
        )}
      </span>
    </Tooltip>
  );
  const paletteCommands: PaletteCommand[] = [
    ...(createHtml ? [{ id: 'open-html', label: '打开 HTML 文件', group: '创建' as const, run: createHtml }] : []),
    ...(onCreatePage
      ? [{ id: 'create', label: '新建页面', group: '创建' as const, run: () => onCreatePage(null) }]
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
    ...[
      { id: 'home', label: '首页', href: '/' },
      { id: 'captures', label: '收集箱', href: '/captures' },
      ...(agentEnabled ? [{ id: 'agent', label: 'Agent', href: '/agent' }] : []),
      { id: 'settings', label: '设置', href: '/settings' },
    ].map(item => ({
      id: item.id,
      label: item.label,
      group: '前往' as const,
      run: () => {
        void navigate(item.href);
      },
    })),
    {
      id: 'trash',
      label: '回收站',
      group: '前往',
      run: openTrash,
    },
    ...(
      [
        { value: 'light', label: '浅色' },
        { value: 'dark', label: '暗色' },
        { value: 'system', label: '跟随系统' },
      ] as const
    ).map(item => ({
      id: `theme:${item.value}`,
      label: item.label,
      group: '外观' as const,
      checked: theme === item.value,
      run: () => changeTheme(item.value),
    })),
    { id: 'shortcuts', label: '键盘快捷键', group: '帮助', shortcut: '⌘/', run: openShortcuts },
  ];
  const sidebar = (
    <div data-shell-sidebar className="h-full min-h-0">
      <Sidebar
        active={
          contentLayout === 'agent'
            ? 'agent'
            : contentLayout === 'collection'
              ? 'captures'
              : contentLayout === 'settings'
                ? 'settings'
                : 'knowledge'
        }
        onNavigate={href => {
          void navigate(href);
        }}
        onOpenCommandPalette={openSearch}
        onToggleCollapsed={() => dispatch({ type: 'toggleSidebar' })}
        account={
          <AccountMenu
            displayName={account.data?.username || '我的账户'}
            onSettings={openSettings}
            onOpenTrash={openTrash}
            onOpenShortcuts={openShortcuts}
          />
        }
        context={
          (contentLayout === 'collection' || contentLayout === 'agent') && sidebarContext != null ? (
            sidebarContext
          ) : contentLayout === 'home' || documentLayout ? (
            <KnowledgeSidebar
              isHome={contentLayout === 'home'}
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
    <>
      {exportDocumentId && (
        <ExportDialog
          key={exportDocumentId}
          treeApi={htmlDocumentApi}
          api={exportApi}
          workspaceId={accountScope}
          initialDocumentIds={[exportDocumentId]}
          returnFocusTo={moreTrigger.current}
          beforeExport={beforeExport}
          disabledReason={exportDisabledReason}
          onClose={() => {
            setExportDocumentId(null);
          }}
        />
      )}
      {htmlWorkspace && queryClient && router && (
        <HtmlPageDialog
          workspaceId={htmlWorkspace}
          api={htmlDocumentApi}
          onClose={() => setHtmlWorkspace(null)}
          onCreated={id => {
            void router.navigate({ to: '/documents/$documentId', params: { documentId: id }, search: {} });
          }}
        />
      )}
      {searchMounted && (
        <CommandPalette
          open={searchOpen}
          query={searchInput}
          workspaceId={accountScope}
          documentApi={api}
          tagsApi={tagsApi}
          searchApi={searchApi}
          commands={paletteCommands}
          onQueryChange={query => {
            setSearchInput(query);
            onSearchQueryChange?.(query.length ? query : undefined);
          }}
          onOpenChange={open => {
            setSearchOpen(open);
            if (!open) {
              setSearchInput('');
              if (!searchSelection.current) onSearchQueryChange?.(undefined);
              searchSelection.current = false;
            }
          }}
          onOpenCapture={async id => {
            searchSelection.current = true;
            await navigate('/captures/' + id);
          }}
          onOpenDocument={async (id, blockId) => {
            searchSelection.current = true;
            await onOpenDocument?.(id, blockId);
          }}
        />
      )}
      {importOpen && (
        <ImportDialog
          open
          {...(importApi === undefined ? {} : { api: importApi })}
          onClose={() => setImportOpen(false)}
        />
      )}
      {queryClient && (
        <DocumentUndoNotice
          api={trashApi}
          onOpenDocument={id => {
            void onOpenDocument?.(id);
          }}
        />
      )}
    </>
  );
  const shell = (
    <EditorToolbarHost.Provider value={setToolbarBinding}>
      <TooltipProvider>
        {contentLayout === 'collection' && <title>收集箱</title>}
        <div ref={shellRef} className="min-h-0 text-kb-fg" data-content-layout={contentLayout}>
          <AppShell
            mobileNav={
              <MobileNav
                active={
                  searchOpen
                    ? 'search'
                    : contentLayout === 'agent'
                      ? 'agent'
                      : contentLayout === 'collection'
                        ? 'captures'
                        : contentLayout === 'settings'
                          ? 'settings'
                          : 'knowledge'
                }
                onNavigate={href => {
                  void navigate(href);
                }}
                onSearch={openSearch}
              />
            }
            overlays={overlays}
            sidebar={sidebar}
            layout={layout}
            dispatch={dispatch}
            topBar={
              contentLayout === 'agent' ? (
                pageTopBar
              ) : (
                <TopBar
                  title={
                    documentLayout ? (
                      <div className="flex min-w-0 items-center gap-1 text-kb-fg">
                        <DocumentBreadcrumbs
                          title={documentTitle}
                          api={api}
                          currentId={currentDocumentId}
                          workspaceId={accountScope}
                          onOpen={openFromPanel}
                        />
                        <span className="truncate font-medium">{documentTitle || '未命名页面'}</span>
                      </div>
                    ) : contentLayout === 'home' ? (
                      '首页'
                    ) : contentLayout === 'collection' ? (
                      collectionTitle
                    ) : (
                      '设置'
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
                        {agentEnabled && (
                          <Tooltip content="Agent" shortcut="⌘J">
                            <IconButton
                              label="与 Agent 讨论这篇文章"
                              icon={<Sparkles aria-hidden="true" />}
                              aria-expanded={layout.rightPanel === 'agent'}
                              onClick={() => dispatch({ type: 'togglePanel', panel: 'agent' })}
                            />
                          </Tooltip>
                        )}
                        <div className="hidden md:block">
                          <Tooltip content="详情" shortcut="⌘⇧I">
                            <IconButton
                              label={contextOpen ? '收起页面详情' : '展开页面详情'}
                              icon={<Info aria-hidden="true" />}
                              aria-expanded={contextOpen}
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
                              label="更多页面操作"
                              icon={<Ellipsis aria-hidden="true" />}
                              disabled={documentLoading}
                            />
                          </PopoverTrigger>
                          <PopoverContent
                            aria-label="更多页面操作"
                            align="end"
                            className="w-60 p-1.5"
                            onKeyDownCapture={event => {
                              if (
                                event.nativeEvent.isComposing ||
                                event.keyCode === 229 ||
                                toolbarBinding?.isComposing()
                              ) {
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
                                event.isComposing ||
                                event.keyCode === 229 ||
                                (event.target instanceof Element &&
                                  event.target.closest('[role="dialog"]')?.getAttribute('data-slot') !==
                                    'popover-content')
                              )
                                event.preventDefault();
                            }}
                          >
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
                                    ?.querySelector<HTMLElement>('[data-tab=History] [role=tab][aria-selected=true]')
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
                                    icon={<Info aria-hidden="true" />}
                                    onClick={() => {
                                      moreFocusTransfer.current = true;
                                      setMoreOpen(false);
                                      dispatch({ type: 'togglePanel', panel: 'details' });
                                    }}
                                  />
                                </div>
                              }
                            />
                          </PopoverContent>
                        </Popover>
                      </>
                    ) : undefined
                  }
                />
              )
            }
            rightPanelLabel={layout.rightPanel === 'agent' ? 'Agent' : '页面详情'}
            onCloseRightPanel={closePanel}
            rightPanel={
              contextOpen ? (
                <ContextPanel
                  embedded
                  onCollapse={closePanel}
                  editorRoot={shellRef}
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
              ) : layout.rightPanel === 'agent' && agentEnabled && contentLayout !== 'settings' ? (
                <AgentPanel
                  selection={agentSelection}
                  onSelectionConsumed={() => setAgentSelection(undefined)}
                  onOpenFullPage={href =>
                    void navigate(href).then(accepted => {
                      if (accepted) closePanel();
                    })
                  }
                  currentDocument={
                    currentDocumentId && documentRevision
                      ? { id: currentDocumentId, title: documentTitle, revision: documentRevision }
                      : undefined
                  }
                  beforeConfirm={beforeAgentApply}
                  onClose={closePanel}
                />
              ) : null
            }
            {...collectionPanelProps}
          >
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
            {contentLayout === 'agent' ? (
              editor
            ) : (
              <article
                className={
                  contentLayout === 'settings'
                    ? 'settings-canvas w-full min-w-0 [&>.editor-slot]:min-h-0'
                    : contentLayout === 'home'
                      ? 'workspace-home-canvas w-full min-w-0 max-w-[1280px]'
                      : contentLayout === 'collection'
                        ? 'collection-canvas mx-auto my-6 w-full min-w-0 max-w-[1440px] px-6 has-[.inbox-workspace]:my-0 has-[.inbox-workspace]:flex has-[.inbox-workspace]:max-w-none has-[.inbox-workspace]:flex-1 has-[.inbox-workspace]:flex-col has-[.inbox-workspace]:px-0 [&>.editor-slot:has(.inbox-workspace)]:flex [&>.editor-slot:has(.inbox-workspace)]:flex-1 [&>.editor-slot:has(.inbox-workspace)]:flex-col'
                        : `writing-canvas box-border mx-auto mb-12 w-full min-w-0 px-5 md:px-10 pt-9 ${readingWidth === 'wide' ? 'max-w-none' : 'max-w-[680px]'}`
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
                {!documentLoading && currentDocumentId && contentLayout !== 'collection' && (
                  <ReferencesSummary
                    documentId={currentDocumentId}
                    content={documentContent}
                    targets={referenceTargets}
                    backlinks={backlinks}
                    onOpen={tab => {
                      selectContextTab(tab);
                      expandContext();
                    }}
                  />
                )}
                <div
                  aria-busy={documentLoading || documentPreparing}
                  className="editor-slot md:max-[1180px]:has-[.document-editor[data-editable=true]]:pl-9 min-h-64 text-base leading-[1.8] text-kb-fg"
                >
                  <AskAgentContext.Provider
                    value={
                      agentEnabled && documentLayout
                        ? {
                            askAgent: selection => {
                              setAgentSelection({ ...selection, id: crypto.randomUUID() });
                              if (layout.rightPanel !== 'agent') dispatch({ type: 'togglePanel', panel: 'agent' });
                            },
                          }
                        : null
                    }
                  >
                    {editor}
                  </AskAgentContext.Provider>
                </div>
              </article>
            )}
          </AppShell>
          {documentLayout && !documentLoading && (
            <WorkspacePageAction documentId={currentDocumentId} fallback={currentPageAction} />
          )}
        </div>
      </TooltipProvider>
    </EditorToolbarHost.Provider>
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
      <CollectionPanelSlotContext.Provider
        value={{ container: collectionContainer, open: openCollectionPanel, close: closeCollectionPanel }}
      >
        {shell}
      </CollectionPanelSlotContext.Provider>
    </PageActionSlotContext.Provider>
  );
}
