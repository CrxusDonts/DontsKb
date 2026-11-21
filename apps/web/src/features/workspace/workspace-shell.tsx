import { backendData } from '@dontskb/api-client';
import type { EditorDocument } from '@dontskb/editor';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Kbd } from '@dontskb/ui/kit/kbd';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { QueryClientContext } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { Check, Ellipsis, Info, Maximize2, Minimize2, Sparkles } from 'lucide-react';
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
import { queryKeys } from '../../app/query-keys';
import { useThemePreference } from '../../app/theme';
import { getPlatform } from '../../platform/runtime';
import { isImeComposing } from '../../ui/ime';
import { useAccountId } from '../auth/account-scope';
import type { SaveStatus } from '../documents/editing/save-controller';
import { PeekDocumentContext, type PeekDocumentController } from '../documents/peek-document-dialog';
import type { ReferenceTargets } from '../documents/references/document-references';
import type { BacklinksState } from '../documents/references/use-backlinks';
import type { DocumentTagsApi } from '../documents/tags/use-document-tags';
import type { DocumentApi } from '../documents/use-document';
import { useDocumentApi } from '../documents/use-document';
import { type AgentInsertMode, AskAgentContext } from '../editor/selection/ask-agent-context';
import { EditorToolbarHost, type ToolbarBinding } from '../editor/toolbars/format-toolbar';
import type { WorkspaceExportApi } from '../exports/export-api';
import type { WorkspaceImportApi } from '../imports/import-api';
import { FavoriteButton } from '../navigation/favorite-pages';
import type { AgentSelection } from '../personal-agent/conversation/agent-selection';
import type { DocumentSearchApi } from '../search/use-document-search';
import { AppShell, type AppShellProps } from '../shell/app-shell';
import { type CollectionPanelRequest, CollectionPanelSlotContext } from '../shell/collection-panel-slot';
import type { PaletteCommand } from '../shell/command-palette';
import { MobileNav } from '../shell/mobile-nav';
import { PageActionSlotContext } from '../shell/page-action-slot';
import { ShellAccountMenu, ShellAgentPanel, useWorkspaceShortcuts } from '../shell/shared-shell';
import { shellCommands } from '../shell/shell-commands';
import { useShellLayout } from '../shell/shell-layout-state';
import { Sidebar } from '../shell/sidebar';
import { TopBar } from '../shell/top-bar';
import { DocumentUndoNotice } from '../trash/document-undo-notice';
import type { TrashApi } from '../trash/trash-api';
import { DocumentTitleInput } from './document-title-input';
import { DocumentBreadcrumbs } from './navigation/document-breadcrumbs';
import type { ContextTab } from './panels/context-panel';
import { readingWidthWillChangeEvent, useReadingFontPreference, useReadingWidthPreference } from './reading-preference';
import { documentTreeQueryKey } from './tree/use-document-tree';
import '../../styles/base.css';

const ReferencesSummary = lazy(() =>
  import('../documents/references/references-summary').then(m => ({ default: m.ReferencesSummary })),
);
const PeekDocumentDialog = lazy(() =>
  import('../documents/peek-document-dialog').then(m => ({ default: m.PeekDocumentDialog })),
);
const FloatingEdgeToc = lazy(() => import('./panels/floating-edge-toc').then(m => ({ default: m.FloatingEdgeToc })));
const ExportDialog = lazy(() => import('../exports/export-dialog').then(m => ({ default: m.ExportDialog })));
const HtmlPageDialog = lazy(() => import('../html/html-page-dialog').then(m => ({ default: m.HtmlPageDialog })));
const ImportDialog = lazy(() => import('../imports/import-dialog').then(m => ({ default: m.ImportDialog })));
const CommandPalette = lazy(() => import('../shell/command-palette').then(m => ({ default: m.CommandPalette })));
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
  contentLayout?: 'document' | 'collection' | 'home' | 'all-docs' | 'settings' | 'agent';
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
  onCreatePageWithTitle?: ((title: string) => void | Promise<void>) | undefined;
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
const readingReturnAnchorKey = 'dontskb:reading-return-anchor';

function deriveTitleFromMarkdown(markdown: string): string {
  const heading = markdown.match(/^\s*#{1,6}\s+(.+)$/m)?.[1];
  const firstLine =
    heading ??
    markdown
      .split(/\r?\n/)
      .map(line => line.trim())
      .find(Boolean) ??
    '';
  const cleaned = firstLine
    .replace(/^[-*+>\s]+/, '')
    .replace(/[`*_~[\]]/g, '')
    .trim();
  return cleaned ? Array.from(cleaned).slice(0, 48).join('') : 'AI 生成页面';
}
export function WorkspaceShell({
  editor,
  sidebarContext,
  pageTopBar,
  collectionTitle = '收集箱',
  contentLayout = 'document',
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
  onOpenDocument,
  onMoveDocument,
  backlinks,
  referenceTargets,
  tagsApi,
  onCreatePage,
  onCreatePageWithTitle,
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
  const [agentSelection, setAgentSelection] = useState<AgentSelection>();
  const agentDocument = useRef(currentDocumentId);
  agentDocument.current = currentDocumentId;
  const [collectionPanel, setCollectionPanel] = useState<CollectionPanelRequest | null>(null);
  const [, setCollectionHostMountCount] = useState(0);
  const [collectionContainer] = useState(() => {
    const container = globalThis.document?.createElement('div') ?? null;
    if (container) container.className = 'flex h-full min-h-0 flex-col';
    return container;
  });
  const mountCollectionPanel = useCallback(
    (container: HTMLDivElement | null) => {
      if (container && collectionContainer) {
        const wasConnected = collectionContainer.isConnected;
        container.appendChild(collectionContainer);
        if (!wasConnected && collectionContainer.isConnected) setCollectionHostMountCount(count => count + 1);
      }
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
          rightPanelSize: 'reading',
          onCloseRightPanel: () => collectionPanel?.onClose(),
        }
      : {};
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
  const focusMode = documentLayout && Boolean(layout.focusMode);
  const contextOpen = documentLayout && !focusMode && layout.rightPanel === 'details';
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
  const toolbarBindingRef = useRef<ToolbarBinding | null>(null);
  toolbarBindingRef.current = toolbarBinding;
  const lastAgentSelectionRef = useRef<{ documentId?: string | undefined; from: number; to: number } | null>(null);
  const accountId = useAccountId();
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
    lastAgentSelectionRef.current = null;
    dispatch({ type: 'setDrawer', open: false });
    setTopBarScrolled(false);
  }, [currentDocumentId, contentLayout]);
  useEffect(() => {
    if (!documentLayout && layout.focusMode) {
      dispatch({ type: 'setFocusMode', active: false });
    }
  }, [documentLayout, layout.focusMode, dispatch]);
  useEffect(() => {
    if (!documentLayout) return;
    const onFocusKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event)) return;
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'f') {
        if (document.querySelector('[role="dialog"], dialog[open]')) return;
        event.preventDefault();
        event.stopPropagation();
        dispatch({ type: 'toggleFocusMode' });
        return;
      }
      if (event.key === 'Escape' && focusMode && !event.defaultPrevented) {
        if (
          document.querySelector(
            '[role="dialog"], dialog[open], [role="menu"], [role="listbox"], [data-slot="popover-content"]',
          )
        ) {
          return;
        }
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) {
          return;
        }
        event.preventDefault();
        dispatch({ type: 'setFocusMode', active: false });
      }
    };
    window.addEventListener('keydown', onFocusKeyDown, true);
    return () => window.removeEventListener('keydown', onFocusKeyDown, true);
  }, [documentLayout, focusMode, dispatch]);
  useEffect(() => {
    setSearchInput(searchQuery ?? '');
    if (searchQuery !== undefined) {
      setSearchMounted(true);
      setSearchOpen(true);
    }
  }, [searchQuery]);
  useWorkspaceShortcuts({
    agentPanelEnabled: contentLayout !== 'settings',
    detailsEnabled: documentLayout,
    dispatch,
    onSearch: openSearch,
    onCreatePage:
      onCreatePage && !createPageBusy && (contentLayout === 'home' || contentLayout === 'all-docs' || documentLayout)
        ? () => onCreatePage(null)
        : undefined,
    onShortcuts: openShortcuts,
    dialogSelector: '[role="dialog"], dialog[open]',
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
          const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          void (async () => {
            try {
              if (beforeWorkspaceNavigation && !(await beforeWorkspaceNavigation())) return false;
              const [{ rememberHtmlDialogTrigger }, authResult] = await Promise.all([
                import('../html/html-dialog'),
                backendClient.GET('/api/v1/auth/me'),
              ]);
              if (trigger) rememberHtmlDialogTrigger(trigger);
              const data = backendData(authResult);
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
        isImeComposing(event) ||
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
      <span aria-label="保存状态" aria-live="polite" className="inline-flex items-center gap-1.5 text-kb-fg-faint">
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
          <>
            {saveStatus === 'saved' ? (
              <Check aria-hidden="true" className="size-3 text-kb-primary/80" />
            ) : (
              <span aria-hidden="true" className="size-1.5 rounded-full bg-kb-primary/75 motion-safe:animate-pulse" />
            )}
            <span>{saveLabel}</span>
          </>
        )}
        {saveStatus === 'storage-error' && onSaveStatusClick && (
          <Button size="sm" variant="ghost" onClick={onSaveStatusClick}>
            重试
          </Button>
        )}
      </span>
    </Tooltip>
  );
  const createPageWithTitle =
    onCreatePageWithTitle ??
    (queryClient && (onOpenDocument || router)
      ? async (title: string) => {
          const trimmed = title.trim();
          if (!trimmed) return;
          if (beforeWorkspaceNavigation && !(await beforeWorkspaceNavigation())) return;
          const { createEmptyDocument } = await import('@dontskb/editor');
          const created = await htmlDocumentApi.createDocument({
            title: trimmed,
            content: createEmptyDocument(crypto.randomUUID()),
            parentId: null,
          });
          queryClient.setQueryData(queryKeys.documents.detail(created.id), created);
          void queryClient.invalidateQueries({ queryKey: documentTreeQueryKey });
          if (onOpenDocument) await onOpenDocument(created.id);
          else if (router)
            await router.navigate({ to: '/documents/$documentId', params: { documentId: created.id }, search: {} });
        }
      : undefined);
  const canInsertIntoDocument =
    documentLayout && !documentEditingDisabled && toolbarBinding !== null && toolbarBinding.editor.isEditable;
  const insertIntoDocument = useCallback(async (markdown: string, mode: AgentInsertMode) => {
    const binding = toolbarBindingRef.current;
    const targetDocId = agentDocument.current;
    if (!binding || binding.editor.isDestroyed || !binding.editor.isEditable || binding.isComposing()) return;
    const trimmed = markdown.trim();
    if (!trimmed) return;
    const [{ fromMarkdown, repairMissingBlockIds }, { Fragment, Slice }] = await Promise.all([
      import('@dontskb/editor'),
      import('@tiptap/pm/model'),
    ]);
    const currentBinding = toolbarBindingRef.current;
    if (
      !currentBinding ||
      currentBinding.editor !== binding.editor ||
      currentBinding.editor.isDestroyed ||
      !currentBinding.editor.isEditable ||
      currentBinding.isComposing() ||
      agentDocument.current !== targetDocId
    )
      return;
    const activeEditor = currentBinding.editor;
    const parsed = repairMissingBlockIds(fromMarkdown(trimmed).content);
    const jsonNodes = parsed.content ?? [];
    if (jsonNodes.length === 0) return;
    const pmNodes = jsonNodes.map(node => activeEditor.state.schema.nodeFromJSON(node));
    const { doc, selection } = activeEditor.state;
    const tr = activeEditor.state.tr;
    if (mode === 'append') {
      const slice = new Slice(Fragment.fromArray(pmNodes), 0, 0);
      if (activeEditor.isEmpty) {
        tr.replaceRange(0, doc.content.size, slice);
      } else {
        tr.replaceRange(doc.content.size, doc.content.size, slice);
      }
    } else if (mode === 'replace') {
      const openStart = pmNodes[0]?.type.name === 'paragraph' ? 1 : 0;
      const openEnd = pmNodes.at(-1)?.type.name === 'paragraph' ? 1 : 0;
      const slice = new Slice(Fragment.fromArray(pmNodes), openStart, openEnd);
      const remembered = lastAgentSelectionRef.current;
      const range =
        selection.from < selection.to
          ? { from: selection.from, to: selection.to }
          : remembered && remembered.documentId === targetDocId
            ? {
                from: Math.max(0, Math.min(remembered.from, doc.content.size)),
                to: Math.max(0, Math.min(remembered.to, doc.content.size)),
              }
            : { from: selection.to, to: selection.to };
      tr.replaceRange(range.from, range.to, slice);
      lastAgentSelectionRef.current = null;
    } else {
      const openStart = pmNodes[0]?.type.name === 'paragraph' ? 1 : 0;
      const openEnd = pmNodes.at(-1)?.type.name === 'paragraph' ? 1 : 0;
      if (activeEditor.isEmpty) {
        tr.replaceRange(0, doc.content.size, new Slice(Fragment.fromArray(pmNodes), 0, 0));
      } else {
        tr.replaceRange(selection.to, selection.to, new Slice(Fragment.fromArray(pmNodes), openStart, openEnd));
      }
    }
    activeEditor.view.dispatch(tr.scrollIntoView());
    activeEditor.view.focus();
  }, []);
  const createPageFromAnswer =
    queryClient && (onOpenDocument || router)
      ? async (markdown: string) => {
          const trimmed = markdown.trim();
          if (!trimmed) return;
          if (beforeWorkspaceNavigation && !(await beforeWorkspaceNavigation())) return;
          const { fromMarkdown, repairMissingBlockIds } = await import('@dontskb/editor');
          const content = repairMissingBlockIds(fromMarkdown(trimmed).content);
          const created = await htmlDocumentApi.createDocument({
            operationId: crypto.randomUUID(),
            title: deriveTitleFromMarkdown(trimmed),
            content,
            parentId: null,
          });
          queryClient.setQueryData(queryKeys.documents.detail(created.id), created);
          void queryClient.invalidateQueries({ queryKey: documentTreeQueryKey });
          if (onOpenDocument) await onOpenDocument(created.id);
          else if (router)
            await router.navigate({ to: '/documents/$documentId', params: { documentId: created.id }, search: {} });
        }
      : undefined;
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
      settingsHref: '/settings',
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
        account={<ShellAccountMenu onSettings={openSettings} onOpenTrash={openTrash} onOpenShortcuts={openShortcuts} />}
        context={
          (contentLayout === 'collection' || contentLayout === 'agent') && sidebarContext != null ? (
            typeof sidebarContext === 'function' ? (
              sidebarContext(() => dispatch({ type: 'setDrawer', open: false }))
            ) : (
              sidebarContext
            )
          ) : contentLayout === 'home' || contentLayout === 'all-docs' || documentLayout ? (
            <Suspense
              fallback={
                <div aria-hidden="true" className="space-y-2 px-1.5 py-1">
                  <Skeleton className="h-8 w-full rounded-[9px] bg-white/55 [[data-theme=dark]_&]:bg-white/8" />
                  <Skeleton className="h-6 w-12 rounded-md bg-white/45 [[data-theme=dark]_&]:bg-white/6" />
                  {[82, 68, 90, 60].map((width, index) => (
                    <div key={index} className={index === 1 ? 'flex h-7 items-center pl-4' : 'flex h-7 items-center'}>
                      <Skeleton
                        className="h-3 rounded-full bg-white/55 [[data-theme=dark]_&]:bg-white/8"
                        style={{ width: `${width}%` }}
                      />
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
    <>
      {exportDocumentId && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}
      {htmlWorkspace && queryClient && router && (
        <Suspense fallback={null}>
          <HtmlPageDialog
            workspaceId={htmlWorkspace}
            api={htmlDocumentApi}
            onClose={() => setHtmlWorkspace(null)}
            onCreated={id => {
              void router.navigate({ to: '/documents/$documentId', params: { documentId: id }, search: {} });
            }}
          />
        </Suspense>
      )}
      {searchMounted && (
        <Suspense fallback={null}>
          <CommandPalette
            open={searchOpen}
            query={searchInput}
            workspaceId={accountScope}
            documentApi={api}
            tagsApi={tagsApi}
            searchApi={searchApi}
            commands={paletteCommands}
            onCreatePageWithTitle={createPageWithTitle}
            onPeekDocument={peekController.openPeek}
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
        </Suspense>
      )}
      {peekTarget && (
        <Suspense fallback={null}>
          <PeekDocumentDialog
            documentId={peekTarget.documentId}
            targetBlockId={peekTarget.blockId}
            api={api}
            tagsApi={tagsApi}
            workspaceId={accountScope}
            onClose={() => setPeekTarget(null)}
            onPeekDocument={peekController.openPeek}
            onOpenFullPage={async (id, blockId) => {
              if (onOpenDocument) await onOpenDocument(id, blockId);
              else await navigate(`/documents/${id}${blockId ? `?block=${encodeURIComponent(blockId)}` : ''}`);
            }}
          />
        </Suspense>
      )}
      {importOpen && (
        <Suspense fallback={null}>
          <ImportDialog
            open
            {...(importApi === undefined ? {} : { api: importApi })}
            onClose={() => setImportOpen(false)}
          />
        </Suspense>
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
            onMainScroll={documentLayout ? scrollTop => setTopBarScrolled(scrollTop >= 48) : undefined}
            topBar={
              focusMode ? undefined : contentLayout === 'agent' ? (
                pageTopBar
              ) : (
                <TopBar
                  seamlessAtTop={documentLayout}
                  scrolled={topBarScrolled}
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
                    ) : contentLayout === 'all-docs' ? (
                      '全部文档'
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
                        <div className="hidden md:block">
                          <Tooltip content="专注模式" shortcut="⌘⇧F">
                            <IconButton
                              label="进入专注模式"
                              icon={<Maximize2 aria-hidden="true" />}
                              aria-pressed={focusMode}
                              onClick={() => dispatch({ type: 'toggleFocusMode' })}
                            />
                          </Tooltip>
                        </div>
                        <Tooltip content="Agent" shortcut="⌘J">
                          <IconButton
                            label="与 Agent 讨论这篇文章"
                            icon={<Sparkles aria-hidden="true" />}
                            aria-expanded={layout.rightPanel === 'agent'}
                            className={cn(layout.rightPanel === 'agent' && 'bg-kb-tint text-kb-primary')}
                            onClick={() => dispatch({ type: 'togglePanel', panel: 'agent' })}
                          />
                        </Tooltip>
                        <div className="hidden md:block">
                          <Tooltip content="详情" shortcut="⌘⇧I">
                            <IconButton
                              label={contextOpen ? '收起页面详情' : '展开页面详情'}
                              icon={<Info aria-hidden="true" />}
                              aria-expanded={contextOpen}
                              className={cn(contextOpen && 'bg-kb-tint text-kb-primary')}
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
                            <Suspense fallback={null}>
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
                              </PopoverLazyFocus>
                            </Suspense>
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
                <Suspense
                  fallback={
                    <div
                      role="status"
                      aria-label="正在载入页面详情"
                      aria-busy="true"
                      className="flex h-full min-h-0 flex-col bg-kb-surface"
                    >
                      <span className="sr-only">正在载入页面详情</span>
                      <div className="flex h-[46px] shrink-0 items-center justify-between border-b border-kb-line px-4">
                        <Skeleton className="h-4 w-28 rounded-full" />
                        <Skeleton className="size-7 rounded-md bg-kb-subtle" />
                      </div>
                      <div className="flex gap-2 border-b border-kb-line px-4 py-2.5">
                        {[36, 36, 52, 36, 36].map((width, index) => (
                          <Skeleton key={index} className="h-6 rounded-full bg-kb-subtle" style={{ width }} />
                        ))}
                      </div>
                      <div className="space-y-3 p-4">
                        <Skeleton className="h-3.5 w-4/5 rounded-full" />
                        <Skeleton className="h-3.5 w-3/5 rounded-full bg-kb-subtle" />
                        <Skeleton className="h-3.5 w-11/12 rounded-full" />
                        <Skeleton className="h-3.5 w-2/3 rounded-full bg-kb-subtle" />
                      </div>
                    </div>
                  }
                >
                  <ContextPanel
                    embedded
                    onCollapse={closePanel}
                    onSwitchToAgent={() => dispatch({ type: 'togglePanel', panel: 'agent' })}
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
                </Suspense>
              ) : layout.rightPanel === 'agent' && contentLayout !== 'settings' ? (
                <div className="flex h-full min-h-0 flex-col">
                  {documentLayout && (
                    <div className="flex h-8 shrink-0 items-center justify-between border-b border-kb-line bg-kb-subtle/40 px-2.5">
                      <span className="text-[11.5px] font-medium text-kb-fg-muted">助手模式</span>
                      <Button
                        variant="ghost"
                        size="sm"
                        type="button"
                        className="h-6 gap-1 px-2 text-[11.5px] text-kb-fg-muted hover:text-kb-fg"
                        onClick={() => dispatch({ type: 'togglePanel', panel: 'details' })}
                      >
                        <Info size={12} aria-hidden="true" />
                        切换到页面详情
                      </Button>
                    </div>
                  )}
                  <div className="min-h-0 flex-1">
                    <ShellAgentPanel
                      visible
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
                      onInsertToDocument={canInsertIntoDocument ? insertIntoDocument : undefined}
                      onCreatePageFromAnswer={createPageFromAnswer}
                      onClose={closePanel}
                    />
                  </div>
                </div>
              ) : null
            }
            {...collectionPanelProps}
          >
            {focusMode && (
              <div className="fixed top-3 right-4 z-30">
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  aria-label="退出专注模式"
                  onClick={() => dispatch({ type: 'setFocusMode', active: false })}
                  className="kb-glass gap-1.5 rounded-full border border-kb-line/80 px-3 text-xs text-kb-fg-muted opacity-70 shadow-xs transition-opacity duration-200 hover:text-kb-fg hover:opacity-100 focus-visible:opacity-100"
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
            {contentLayout === 'agent' ? (
              editor
            ) : (
              <article
                className={
                  contentLayout === 'settings'
                    ? 'settings-canvas w-full min-w-0 [&>.editor-slot]:min-h-0'
                    : contentLayout === 'home'
                      ? 'workspace-home-canvas w-full min-w-0 max-w-[1280px]'
                      : contentLayout === 'all-docs'
                        ? 'workspace-all-docs-canvas mx-auto w-full min-w-0 max-w-[1280px]'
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
                  <AskAgentContext.Provider
                    value={
                      documentLayout
                        ? {
                            askAgent: selection => {
                              if (selection.from < selection.to) {
                                lastAgentSelectionRef.current = {
                                  documentId: currentDocumentId,
                                  from: selection.from,
                                  to: selection.to,
                                };
                              }
                              setAgentSelection({ ...selection, id: crypto.randomUUID() });
                              if (layout.rightPanel !== 'agent') dispatch({ type: 'togglePanel', panel: 'agent' });
                            },
                            insertIntoDocument: canInsertIntoDocument ? insertIntoDocument : undefined,
                            createPageFromAnswer,
                            ...(currentDocumentId && beforeAgentEdit
                              ? {
                                  askAgentDiagram: async (blockId: string) => {
                                    const baseRevision = await beforeAgentEdit();
                                    if (agentDocument.current !== currentDocumentId) return;
                                    setAgentSelection({
                                      id: crypto.randomUUID(),
                                      text: '',
                                      workflow: {
                                        type: 'replace_article_diagram',
                                        documentId: currentDocumentId,
                                        baseRevision,
                                        blockId,
                                      },
                                    });
                                    if (layout.rightPanel !== 'agent')
                                      dispatch({ type: 'togglePanel', panel: 'agent' });
                                  },
                                }
                              : {}),
                          }
                        : null
                    }
                  >
                    {editor}
                  </AskAgentContext.Provider>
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
        <PeekDocumentContext.Provider value={peekController}>{shell}</PeekDocumentContext.Provider>
      </CollectionPanelSlotContext.Provider>
    </PageActionSlotContext.Provider>
  );
}
