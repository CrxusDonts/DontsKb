import type { EditorDocument } from '@dontskb/editor';
import {
  CheckIcon,
  CloudSlashIcon,
  DotsThreeIcon,
  HouseIcon,
  ListBulletsIcon,
  MagnifyingGlassIcon,
  SidebarSimpleIcon,
  SparkleIcon,
  SpinnerGapIcon,
  TrayIcon,
  WarningIcon,
} from '@phosphor-icons/react';
import { QueryClientContext } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { legacyAgentEnabled, personalAgentEnabled } from '../../app/capabilities';
import { useApiClient } from '../../app/providers';
import { workspaceContentQueryRoots } from '../../app/query-keys';
import { getMobileWindowInfo, subscribeMobileWindow } from '../../platform/mobile-window';
import { getPlatform } from '../../platform/runtime';
import { Button } from '../../ui/button';
import { KeyboardShortcutsDialog } from '../../ui/keyboard-shortcuts';
import { SegmentedControl } from '../../ui/segmented-control';
import { useAccountId } from '../auth/account-scope';
import { AccountMenu } from '../auth/logout-button';
import type { ReferenceTargets } from '../documents/document-references';
import { ReferencesSummary } from '../documents/references-summary';
import type { SaveStatus } from '../documents/save-controller';
import type { BacklinksState } from '../documents/use-backlinks';
import type { DocumentApi } from '../documents/use-document';
import { useDocumentApi } from '../documents/use-document';
import type { DocumentTagsApi } from '../documents/use-document-tags';
import { EditorToolbarHost, FormatToolbarView, type ToolbarBinding } from '../editor/format-toolbar';
import type { WorkspaceExportApi } from '../exports/export-api';
import { rememberHtmlDialogTrigger } from '../html/html-dialog';
import { HtmlPageDialog } from '../html/html-page-dialog';
import type { WorkspaceImportApi } from '../imports/import-api';
import { FavoriteButton, FavoritePages } from '../navigation/favorite-pages';
import { ContextAgentSidebar } from '../personal-agent/context-sidebar';
import { SearchDialog } from '../search/search-dialog';
import type { DocumentSearchApi } from '../search/use-document-search';
import { DocumentUndoNotice } from '../trash/document-undo-notice';
import type { TrashApi } from '../trash/trash-api';
import { TrashDialog } from '../trash/trash-dialog';
import { type ContextTab } from './context-panel';
import { DocumentBreadcrumbs } from './document-breadcrumbs';
import { DocumentTitleInput } from './document-title-input';
import { PageTree } from './page-tree';
import { readingWidthWillChangeEvent, useReadingFontPreference, useReadingWidthPreference } from './reading-preference';
import { usePageTreeResize } from './use-page-tree-resize';
import {
  WorkspaceAgentPanel as AgentPanel,
  WorkspaceContextPanel as ContextPanel,
  WorkspacePageAction,
} from './workspace-content-regions';
import { createWorkspacePanelState, workspacePanelReducer } from './workspace-panel-state';
import './workspace-redesign.css';
import './mobile-workspace.css';

export interface WorkspaceShellProps {
  editor: ReactNode;
  contentLayout?: 'document' | 'collection' | 'home' | 'settings';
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
  viewMode?: ('browse' | 'edit') | undefined;
  onViewModeChange?: ((mode: 'browse' | 'edit') => void) | undefined;
  viewModeChangeDisabledReason?: string | undefined;
  activeContextTab?: ContextTab | undefined;
  onActiveContextTabChange?: ((tab: ContextTab) => void) | undefined;
  exportApi?: WorkspaceExportApi | undefined;
  beforeExport?: (() => Promise<void>) | undefined;
  exportDisabledReason?: string | undefined;
  importApi?: WorkspaceImportApi | undefined;
  trashApi?: TrashApi | undefined;
  currentPageAction?: ReactNode | undefined;
  beforeAgentApply?: ((documentId: string) => Promise<boolean>) | undefined;
  prepareAgentEdit?: import('../agent/agent-panel-props').AgentPanelProps['prepareAgentEdit'];
  onAgentApplyingChange?: ((documentId: string | null) => void) | undefined;
}

const pageTreePreferenceKey = 'dontskb:page-tree-collapsed';
const contextPanelPreferenceKey = 'dontskb:context-panel-collapsed';
const readingReturnAnchorKey = 'dontskb:reading-return-anchor';
const narrowViewportQuery = '(max-width: 719px)';
const mediumViewportQuery = '(min-width: 720px) and (max-width: 1179px)';

function readCollapsePreference(key: string, fallback = false) {
  const stored = globalThis.localStorage?.getItem(key);
  return stored === null ? fallback : stored === 'true';
}

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia?.(query).matches ?? false);

  useEffect(() => {
    const mediaQuery = window.matchMedia?.(query);
    if (mediaQuery === undefined) {
      return undefined;
    }

    const updateMatches = () => setMatches(mediaQuery.matches);
    updateMatches();
    mediaQuery.addEventListener('change', updateMatches);

    return () => mediaQuery.removeEventListener('change', updateMatches);
  }, [query]);

  return matches;
}

const saveStatusDetails = {
  saved: { label: '已保存', Icon: CheckIcon },
  dirty: { label: '保存中', Icon: SpinnerGapIcon },
  saving: { label: '保存中', Icon: SpinnerGapIcon },
  offline: { label: '尚未同步', Icon: CloudSlashIcon },
  conflict: { label: '冲突', Icon: WarningIcon },
  'storage-error': { label: '本地保存失败', Icon: WarningIcon },
} as const;

export function WorkspaceShell({
  editor,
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
  viewMode,
  onViewModeChange,
  viewModeChangeDisabledReason,
  activeContextTab,
  onActiveContextTabChange,
  trashApi,
  currentPageAction,
  beforeAgentApply,
  prepareAgentEdit,
  onAgentApplyingChange,
}: WorkspaceShellProps) {
  const queryClient = useContext(QueryClientContext);
  const apiClient = useApiClient();
  const htmlDocumentApi = useDocumentApi(api);
  const [htmlWorkspace, setHtmlWorkspace] = useState<string | null>(null);
  const [personalOpen, setPersonalOpen] = useState(false);
  const [htmlOpenError, setHtmlOpenError] = useState<string | null>(null);
  const router = useRouter({ warn: false });
  const workspaceNavigationPending = useRef(false);
  const openWorkspaceHome = async () => {
    if (!router || workspaceNavigationPending.current) return;
    workspaceNavigationPending.current = true;
    try {
      if (beforeWorkspaceNavigation && !(await beforeWorkspaceNavigation())) return;
      await router.navigate({ to: '/', search: getPlatform().kind === 'mobile' ? { home: 'knowledge' } : {} });
      dispatchPanels({ type: 'overlay/dismiss' });
    } catch {
      // Keep the current document mounted if its departure checkpoint fails.
    } finally {
      workspaceNavigationPending.current = false;
    }
  };
  const openCaptures = async (captureId?: string) => {
    if (!router || workspaceNavigationPending.current) return;
    workspaceNavigationPending.current = true;
    try {
      if (beforeWorkspaceNavigation && !(await beforeWorkspaceNavigation())) return;
      if (captureId) await router.navigate({ to: '/captures/$captureId', params: { captureId } });
      else await router.navigate({ to: '/captures' });
    } catch {
      // A failed departure checkpoint keeps the current document mounted.
    } finally {
      workspaceNavigationPending.current = false;
    }
  };
  const [panels, dispatchPanels] = useReducer(
    workspacePanelReducer,
    searchQuery !== undefined,
    createWorkspacePanelState,
  );
  const accountId = useAccountId();
  const accountScope = accountId ?? workspaceId;
  const {
    agentOpen: storedAgentOpen,
    agentMounted,
    mobilePanel,
    mediumContextOpen,
    searchMounted,
    searchOpen,
  } = panels;
  const agentOpen = legacyAgentEnabled && storedAgentOpen;
  const agentTrigger = useRef<HTMLButtonElement>(null);
  const [titleComposing, setTitleComposing] = useState(false);
  useEffect(() => setTitleComposing(false), [currentDocumentId]);
  const viewModeSwitchLockedReason =
    viewModeChangeDisabledReason ?? (titleComposing ? '正在输入标题，请结束输入后再切换模式。' : undefined);
  const mobileScroll = useRef(0);
  const openAgent = () => {
    if (!legacyAgentEnabled) return;
    if (getPlatform().kind === 'mobile' && !agentOpen) mobileScroll.current = window.scrollY;
    dispatchPanels({ type: 'agent/open' });
  };
  const closeAgent = () => {
    if (!agentOpen) return;
    dispatchPanels({ type: 'agent/close' });
    requestAnimationFrame(() => {
      if (getPlatform().kind === 'mobile') window.scrollTo({ top: mobileScroll.current });
      if (isNarrowViewport) mobileActions.current?.querySelector('summary')?.focus({ preventScroll: true });
      else agentTrigger.current?.focus({ preventScroll: true });
    });
  };
  useEffect(() => {
    if (!legacyAgentEnabled) return;
    const open = (event: Event) => {
      if (event instanceof CustomEvent && event.detail?.settled) return;
      if (getPlatform().kind === 'mobile') mobileScroll.current = window.scrollY;
      dispatchPanels({ type: 'agent/open' });
    };
    window.addEventListener('dontskb:agent-context', open);
    window.addEventListener('dontskb:agent-command', open);
    return () => {
      window.removeEventListener('dontskb:agent-context', open);
      window.removeEventListener('dontskb:agent-command', open);
    };
  }, []);
  const [pagesCollapsed, setPagesCollapsed] = useState(() => readCollapsePreference(pageTreePreferenceKey));
  const [contextCollapsed, setContextCollapsed] = useState(() =>
    readCollapsePreference(contextPanelPreferenceKey, true),
  );
  const [readingWidth] = useReadingWidthPreference();
  const [readingFont] = useReadingFontPreference();
  useEffect(() => {
    // Navigation (including creating a page) dismisses the mobile overlay,
    // while keeping the tree itself mounted with its expansion/scroll state.
    dispatchPanels({ type: 'document/change' });
  }, [currentDocumentId]);
  const [searchInput, setSearchInput] = useState(searchQuery ?? '');
  const [trashOpen, setTrashOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const mobileActions = useRef<HTMLDetailsElement>(null);
  const shortcutReturnFocus = useRef<HTMLElement | null>(null);
  const openShortcuts = () => {
    shortcutReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setShortcutsOpen(true);
  };
  const closeMobileActions = () => {
    if (mobileActions.current) mobileActions.current.open = false;
  };
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (mobileActions.current?.querySelector('[role="dialog"], dialog[open]')) return;
      if (!mobileActions.current?.contains(event.target as Node)) closeMobileActions();
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);
  const nativeMobile = getPlatform().kind === 'mobile';
  const mobileWindow = useSyncExternalStore(subscribeMobileWindow, getMobileWindowInfo, () => null);
  const nativeWidth =
    mobileWindow?.fold?.orientation === 'vertical' && (mobileWindow.fold.separating || mobileWindow.fold.occluding)
      ? Math.max(mobileWindow.fold.x, mobileWindow.width - mobileWindow.fold.x - mobileWindow.fold.width)
      : mobileWindow?.width;
  const narrowQuery = useMediaQuery(nativeMobile ? '(max-width: 599px)' : narrowViewportQuery);
  const mediumQuery = useMediaQuery(nativeMobile ? '(min-width: 600px)' : mediumViewportQuery);
  const isNarrowViewport = nativeMobile && nativeWidth ? nativeWidth < 600 : narrowQuery;
  const isMediumViewport = nativeMobile && nativeWidth ? nativeWidth >= 600 : mediumQuery;
  useEffect(() => {
    if (!nativeMobile || !agentOpen) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
    };
  }, [nativeMobile, agentOpen]);
  const assistantNeedsNavigationSpace = useMediaQuery('(max-width: 1179px)');
  const pageTreeResize = usePageTreeResize(!isNarrowViewport && !pagesCollapsed);
  const shellRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!currentDocumentId || documentLoading || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      return;
    const animation = shellRef.current
      ?.querySelector<HTMLElement>('.writing-canvas')
      ?.animate?.([{ opacity: 0.5 }, { opacity: 1 }], { duration: 140, easing: 'ease-out' });
    return () => animation?.cancel();
  }, [currentDocumentId, documentLoading]);
  const pendingWidthAnchor = useRef<{ blockId?: string; offset: number; scrollY: number } | null>(null);
  const restorePanelFocus = useRef<'pages' | 'context' | null>(null);
  const overlayPanel = isNarrowViewport ? mobilePanel : isMediumViewport && mediumContextOpen ? 'context' : null;
  const trashReturnFocus = useRef<HTMLElement | null>(null);
  const openTrash = () => {
    trashReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setTrashOpen(true);
  };
  const closeTrash = useCallback(() => {
    setTrashOpen(false);
    requestAnimationFrame(() => trashReturnFocus.current?.focus({ preventScroll: true }));
  }, []);

  const captureReadingAnchor = useCallback(() => {
    const main = shellRef.current?.querySelector<HTMLElement>('.workspace-main');
    const top = shellRef.current?.querySelector<HTMLElement>('.workspace-topbar')?.getBoundingClientRect().bottom ?? 0;
    const anchor = main
      ? [...main.querySelectorAll<HTMLElement>('.document-editor-content [data-blockid]')].find(
          block => block.getBoundingClientRect().bottom > top,
        )
      : undefined;
    return {
      ...(anchor?.dataset.blockid ? { blockId: anchor.dataset.blockid } : {}),
      offset: anchor?.getBoundingClientRect().top ?? top,
      scrollY: window.scrollY,
    };
  }, []);

  const restoreReadingAnchor = useCallback((anchor: { blockId?: string; offset: number; scrollY: number }) => {
    const main = shellRef.current?.querySelector<HTMLElement>('.workspace-main');
    const restored = anchor.blockId
      ? main?.querySelector<HTMLElement>(`[data-blockid="${CSS.escape(anchor.blockId)}"]`)
      : undefined;
    if (restored) window.scrollBy(0, restored.getBoundingClientRect().top - anchor.offset);
    else window.scrollTo({ top: anchor.scrollY, behavior: 'instant' });
  }, []);

  useEffect(() => {
    const remember = () => {
      pendingWidthAnchor.current = captureReadingAnchor();
    };
    window.addEventListener(readingWidthWillChangeEvent, remember);
    return () => window.removeEventListener(readingWidthWillChangeEvent, remember);
  }, [captureReadingAnchor]);

  useEffect(() => {
    if (!nativeMobile || viewMode === 'edit') return;
    let anchor = captureReadingAnchor();
    let frame = 0;
    const remember = () => {
      if (!frame) anchor = captureReadingAnchor();
    };
    const resize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        restoreReadingAnchor(anchor);
        frame = 0;
        anchor = captureReadingAnchor();
      });
    };
    window.addEventListener('scroll', remember, { passive: true });
    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', remember);
      window.removeEventListener('resize', resize);
    };
  }, [nativeMobile, viewMode, captureReadingAnchor, restoreReadingAnchor]);

  useLayoutEffect(() => {
    const anchor = pendingWidthAnchor.current;
    if (!anchor) return;
    pendingWidthAnchor.current = null;
    restoreReadingAnchor(anchor);
  }, [readingWidth, readingFont, restoreReadingAnchor]);

  useLayoutEffect(() => {
    if (!currentDocumentId) return;
    const raw = globalThis.sessionStorage?.getItem(readingReturnAnchorKey);
    if (!raw) return;
    try {
      const saved = JSON.parse(raw) as { documentId: string; blockId?: string; offset: number; scrollY: number };
      if (saved.documentId !== currentDocumentId) return;
      globalThis.sessionStorage?.removeItem(readingReturnAnchorKey);
      requestAnimationFrame(() => restoreReadingAnchor(saved));
    } catch {
      globalThis.sessionStorage?.removeItem(readingReturnAnchorKey);
    }
  }, [currentDocumentId, restoreReadingAnchor]);

  useLayoutEffect(() => {
    if (!overlayPanel) {
      if (restorePanelFocus.current) {
        shellRef.current
          ?.querySelector<HTMLButtonElement>(
            restorePanelFocus.current === 'pages'
              ? '.pages-reveal'
              : isNarrowViewport
                ? '.mobile-page-actions summary'
                : '.context-reveal',
          )
          ?.focus({ preventScroll: true });
        restorePanelFocus.current = null;
      }
      return;
    }
    const root = shellRef.current;
    const panel = root?.querySelector<HTMLElement>(overlayPanel === 'pages' ? '.page-tree' : '.context-panel');
    if (!root || !panel) return;
    const background = [...root.children].filter(
      (element): element is HTMLElement =>
        element instanceof HTMLElement &&
        !element.contains(panel) &&
        element !== panel &&
        element.matches('.workspace-main, .navigation-slot, .context-panel[data-open="true"], .agent-panel'),
    );
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const previousInert = background.map(element => element.inert);
    background.forEach(element => {
      element.inert = true;
    });
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    // The navigation visibility transition must start before focus can enter it.
    let frame = 0;
    const focusPanel = () => {
      // A user may already have entered a control while the drawer was appearing.
      if (panel.contains(document.activeElement)) return;
      const trigger = panel.querySelector<HTMLButtonElement>('.panel-heading button');
      if (!trigger) return;
      trigger.focus({ preventScroll: true });
      if (document.activeElement !== trigger) frame = requestAnimationFrame(focusPanel);
    };
    frame = requestAnimationFrame(focusPanel);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest('dialog, [role="dialog"]') !== panel) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        restorePanelFocus.current = overlayPanel;
        dispatchPanels({ type: 'overlay/dismiss' });
      } else if (event.key === 'Tab') {
        const controls = [
          ...panel.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], summary, [tabindex]:not([tabindex="-1"])',
          ),
        ].filter(element => element.tabIndex >= 0 && element.checkVisibility() && !element.closest('[inert]'));
        // Safari may omit buttons from its native Tab order. Advance explicitly so
        // every drawer control remains reachable and focus cannot escape to chrome.
        event.preventDefault();
        const activeIndex = controls.findIndex(element => element === document.activeElement);
        const nextIndex = event.shiftKey
          ? (activeIndex <= 0 ? controls.length : activeIndex) - 1
          : (activeIndex + 1) % controls.length;
        controls[nextIndex]?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
      background.forEach((element, index) => {
        element.inert = previousInert[index]!;
      });
      panel.removeAttribute('role');
      panel.removeAttribute('aria-modal');
    };
  }, [overlayPanel, pagesCollapsed, contextCollapsed, isNarrowViewport]);

  useEffect(() => {
    globalThis.localStorage?.setItem(pageTreePreferenceKey, String(pagesCollapsed));
  }, [pagesCollapsed]);

  useEffect(() => {
    globalThis.localStorage?.setItem(contextPanelPreferenceKey, String(contextCollapsed));
  }, [contextCollapsed]);

  useEffect(() => {
    dispatchPanels({
      type: 'viewport/change',
      viewport: isNarrowViewport ? 'narrow' : isMediumViewport ? 'medium' : 'wide',
    });
  }, [isMediumViewport, isNarrowViewport]);

  useEffect(() => {
    setSearchInput(searchQuery ?? '');
    if (searchQuery !== undefined) {
      dispatchPanels({ type: 'search/open' });
    }
  }, [searchQuery]);

  useEffect(() => {
    const openSearch = (event: KeyboardEvent) => {
      if (
        !event.isComposing &&
        !event.defaultPrevented &&
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        event.key === '/'
      ) {
        event.preventDefault();
        shortcutReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setShortcutsOpen(true);
        return;
      }
      if (
        !event.isComposing &&
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        event.key.toLocaleLowerCase() === 'k'
      ) {
        event.preventDefault();
        dispatchPanels({ type: 'search/open' });
      }
    };
    window.addEventListener('keydown', openSearch);
    return () => window.removeEventListener('keydown', openSearch);
  }, []);

  const pagesOpen =
    nativeMobile && (contentLayout === 'collection' || agentOpen)
      ? false
      : isNarrowViewport
        ? mobilePanel === 'pages'
        : !pagesCollapsed && !(agentOpen && assistantNeedsNavigationSpace);
  const contextOpen =
    contentLayout === 'document' &&
    !agentOpen &&
    (isNarrowViewport ? mobilePanel === 'context' : isMediumViewport ? mediumContextOpen : !contextCollapsed);
  const { label: saveLabel, Icon: SaveIcon } = saveStatusDetails[saveStatus];
  const viewport = isNarrowViewport ? 'narrow' : isMediumViewport ? 'medium' : 'wide';

  const collapsePages = () => {
    if (isNarrowViewport) {
      restorePanelFocus.current = 'pages';
      dispatchPanels({ type: 'overlay/dismiss' });
      return;
    }

    restorePanelFocus.current = 'pages';
    setPagesCollapsed(true);
  };

  const expandPages = () => {
    dispatchPanels({ type: 'pages/open', viewport });
    if (isNarrowViewport) {
      return;
    }

    setPagesCollapsed(false);
  };

  const collapseContext = () => {
    if (isNarrowViewport) {
      restorePanelFocus.current = 'context';
      dispatchPanels({ type: 'overlay/dismiss' });
      return;
    }
    if (isMediumViewport) {
      restorePanelFocus.current = 'context';
      dispatchPanels({ type: 'overlay/dismiss' });
      return;
    }

    restorePanelFocus.current = 'context';
    setContextCollapsed(true);
  };

  const [localContextTab, setLocalContextTab] = useState<ContextTab>('Outline');
  const selectedContextTab = activeContextTab ?? localContextTab;
  const selectContextTab = (tab: ContextTab) => {
    setLocalContextTab(tab);
    onActiveContextTabChange?.(tab);
  };
  const expandContext = () => {
    dispatchPanels({ type: 'context/open', viewport });
    if (!isNarrowViewport && !isMediumViewport) setContextCollapsed(false);
  };

  const preserveReadingAnchor = (change: () => void) => {
    const main = shellRef.current?.querySelector<HTMLElement>('.workspace-main');
    const top = shellRef.current?.querySelector<HTMLElement>('.workspace-topbar')?.getBoundingClientRect().bottom ?? 0;
    const anchor = main
      ? [...main.querySelectorAll<HTMLElement>('.document-editor-content [data-blockid]')].find(
          block => block.getBoundingClientRect().bottom > top,
        )
      : undefined;
    const anchorId = anchor?.dataset.blockid;
    const anchorOffset = anchor?.getBoundingClientRect().top;
    const scrollY = window.scrollY;
    change();
    if (anchorId === undefined || anchorOffset === undefined) return;
    requestAnimationFrame(() => {
      const restored = main?.querySelector<HTMLElement>(`[data-blockid="${CSS.escape(anchorId)}"]`);
      if (scrollY === 0) {
        window.scrollTo({ top: 0, behavior: 'instant' });
      } else if (restored) {
        const nextTop =
          shellRef.current?.querySelector<HTMLElement>('.workspace-topbar')?.getBoundingClientRect().bottom ?? top;
        window.scrollBy(0, restored.getBoundingClientRect().top - anchorOffset - (nextTop - top));
      }
    });
  };
  const openFromPanel =
    onOpenDocument === undefined
      ? undefined
      : async (documentId: string, blockId?: string) => {
          await onOpenDocument(documentId, blockId);
          dispatchPanels({ type: 'overlay/dismiss' });
        };
  const openSettings = () => {
    if (workspaceNavigationPending.current) return;
    workspaceNavigationPending.current = true;
    void (async () => {
      try {
        if (beforeWorkspaceNavigation && !(await beforeWorkspaceNavigation())) return;
        if (currentDocumentId) {
          globalThis.sessionStorage?.setItem(
            readingReturnAnchorKey,
            JSON.stringify({ documentId: currentDocumentId, ...captureReadingAnchor() }),
          );
        }
        if (router) await router.navigate({ to: '/settings' });
      } finally {
        workspaceNavigationPending.current = false;
      }
    })();
  };
  const utilityActions = { onSettings: openSettings, onOpenTrash: openTrash, onOpenShortcuts: openShortcuts };

  const focusedCreation = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (
      !currentDocumentId ||
      focusedCreation.current === currentDocumentId ||
      documentLoading ||
      documentPreparing ||
      documentEditingDisabled ||
      viewMode !== 'edit' ||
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
    viewMode,
    documentRevision,
    documentTitle,
  ]);
  useEffect(() => {
    const cycleRegions = (event: KeyboardEvent) => {
      if (
        event.key !== 'F6' ||
        event.isComposing ||
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        document.querySelector('[role="dialog"], dialog[open]')
      )
        return;
      const root = shellRef.current;
      if (!root) return;
      const regions = ['.page-tree', '.workspace-main', '.context-panel', '.agent-panel']
        .map(selector => root.querySelector<HTMLElement>(selector))
        .filter(
          (region): region is HTMLElement =>
            !!region &&
            !region.closest('[inert], [aria-hidden="true"]') &&
            (typeof region.checkVisibility !== 'function' || region.checkVisibility()),
        );
      if (!regions.length) return;
      const active = regions.findIndex(region => region.contains(document.activeElement));
      const next = regions[(active + (event.shiftKey ? -1 : 1) + regions.length) % regions.length];
      const target = next?.matches('.workspace-main')
        ? (next.querySelector<HTMLElement>('.document-title-input:not(:disabled)') ??
          next.querySelector<HTMLElement>('.editor-slot [role="textbox"]') ??
          next.querySelector<HTMLElement>('.writing-canvas'))
        : next?.matches('.page-tree')
          ? next.querySelector<HTMLElement>('[aria-label="搜索页面"]')
          : next?.querySelector<HTMLElement>('button:not(:disabled), textarea:not(:disabled), [tabindex="0"]');
      if (!target) return;
      event.preventDefault();
      target.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', cycleRegions);
    return () => window.removeEventListener('keydown', cycleRegions);
  }, []);
  const [toolbarBinding, setToolbarBinding] = useState<ToolbarBinding | null>(null);
  useLayoutEffect(() => {
    const root = shellRef.current;
    const header = root?.querySelector<HTMLElement>('.workspace-topbar');
    if (!root || !header || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const update = () => {
      const height = `${header.getBoundingClientRect().height}px`;
      if (root.style.getPropertyValue('--editor-header-height') !== height)
        root.style.setProperty('--editor-header-height', height);
    };
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    });
    observer.observe(header);
    update();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      root.style.removeProperty('--editor-header-height');
    };
  }, []);
  return (
    <EditorToolbarHost.Provider value={setToolbarBinding}>
      <div
        ref={shellRef}
        className={`workspace-shell stitch-workspace${nativeMobile ? ' mobile-workspace' : ''}${pagesCollapsed ? ' pages-collapsed' : ''}${(contextCollapsed || contentLayout !== 'document') && !agentOpen ? ' context-collapsed' : ''}${agentOpen ? ' agent-open' : ''}${pageTreeResize.resizing ? ' is-resizing' : ''}`}
        data-content-layout={contentLayout}
        style={
          {
            '--page-tree-width': nativeMobile ? '220px' : `${pageTreeResize.width}px`,
            '--context-panel-width': '340px',
          } as CSSProperties
        }
      >
        {overlayPanel ? (
          <div
            className="workspace-drawer-backdrop"
            aria-hidden="true"
            onClick={() => {
              restorePanelFocus.current = overlayPanel;
              dispatchPanels({ type: 'overlay/dismiss' });
            }}
          />
        ) : null}
        <div className="navigation-slot" data-open={pagesOpen}>
          <PageTree
            navigation={
              <div className="workspace-navigation" aria-label="工作区入口">
                <span className="workspace-navigation-caption">工作台</span>
                <a
                  href="/"
                  className="workspace-nav-link"
                  aria-label="工作区首页"
                  aria-current={contentLayout === 'home' || contentLayout === 'document' ? 'page' : undefined}
                  onClick={event => {
                    if (
                      !router ||
                      event.button !== 0 ||
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey
                    )
                      return;
                    event.preventDefault();
                    void openWorkspaceHome();
                  }}
                >
                  <HouseIcon size={18} aria-hidden="true" />
                  所有文章
                </a>
                <a
                  href="/captures"
                  aria-current={contentLayout === 'collection' ? 'page' : undefined}
                  className="workspace-nav-link"
                  onClick={event => {
                    if (
                      !router ||
                      event.button !== 0 ||
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey
                    )
                      return;
                    event.preventDefault();
                    void openCaptures();
                  }}
                >
                  <TrayIcon size={18} aria-hidden="true" />
                  收集箱
                </a>
              </div>
            }
            hidden={!pagesOpen}
            resizeHandle={nativeMobile ? undefined : pageTreeResize.handle}
            footer={
              <div className="workspace-navigation-footer mt-auto shrink-0 border-0 border-t border-solid border-subtle pt-3">
                <AccountMenu {...utilityActions} />
              </div>
            }
            favorites={
              accountScope ? (
                <FavoritePages
                  workspaceId={accountScope}
                  currentDocumentId={currentDocumentId}
                  onOpenDocument={openFromPanel}
                />
              ) : undefined
            }
            onCollapse={collapsePages}
            onSearch={() => {
              // Pointer clicks do not focus buttons in Safari; preserve the actual opener.
              shellRef.current
                ?.querySelector<HTMLButtonElement>('.page-tree button[aria-label="搜索页面"]')
                ?.focus({ preventScroll: true });
              dispatchPanels({ type: 'search/open' });
            }}
            api={api}
            workspaceId={accountScope}
            currentDocumentId={currentDocumentId}
            onOpenDocument={openFromPanel}
            onMoveDocument={onMoveDocument}
            onCreatePage={onCreatePage}
            onCreateHtml={
              router && queryClient
                ? () => {
                    if (document.activeElement instanceof HTMLElement)
                      rememberHtmlDialogTrigger(document.activeElement);
                    void (async () => {
                      try {
                        if (beforeWorkspaceNavigation && !(await beforeWorkspaceNavigation())) return;
                        const { data } = await apiClient.GET('/api/v1/auth/me');
                        if (!data) throw new Error();
                        setHtmlOpenError(null);
                        setHtmlWorkspace(data.workspaceId);
                      } catch {
                        setHtmlOpenError('无法打开 HTML，请重试。');
                      }
                    })();
                  }
                : undefined
            }
            createPageBusy={createPageBusy}
            createPageError={createPageError}
          />
        </div>
        {htmlWorkspace && queryClient && router ? (
          <HtmlPageDialog
            workspaceId={htmlWorkspace}
            api={htmlDocumentApi}
            onClose={() => setHtmlWorkspace(null)}
            onCreated={id => {
              void router.navigate({ to: '/documents/$documentId', params: { documentId: id }, search: {} });
            }}
          />
        ) : null}
        <main
          inert={(nativeMobile && agentOpen) || undefined}
          aria-hidden={(nativeMobile && agentOpen) || undefined}
          className="workspace-main isolate min-w-0 bg-surface [--workspace-gutter:clamp(1rem,2.5vw,2rem)] px-[var(--workspace-gutter)] py-4 max-[720px]:[--workspace-gutter:1rem]"
        >
          {htmlOpenError ? (
            <p role="alert" className="text-sm text-danger">
              {htmlOpenError}
            </p>
          ) : null}
          <header
            className="workspace-topbar sticky top-0 z-2 -mt-4 mx-[calc(-1*var(--workspace-gutter))] border-0 border-b border-solid border-subtle surface-glass-bar py-2.5"
            data-view-mode={viewMode}
          >
            <div className="workspace-topbar-inner mx-auto flex min-h-9 w-[calc(100%-2*var(--workspace-gutter))] items-center justify-between gap-3 text-[0.8125rem] text-muted max-[720px]:gap-2">
              {nativeMobile && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="搜索页面"
                  onClick={() => dispatchPanels({ type: 'search/open' })}
                >
                  <MagnifyingGlassIcon size={22} />
                </Button>
              )}
              {!pagesOpen && contentLayout !== 'collection' && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="icon-button p-0 pages-reveal"
                  type="button"
                  aria-label="展开页面列表"
                  onClick={expandPages}
                >
                  <SidebarSimpleIcon aria-hidden="true" size={18} />
                </Button>
              )}
              <div className="workspace-location">
                <DocumentBreadcrumbs
                  title={documentTitle}
                  api={api}
                  currentId={currentDocumentId}
                  workspaceId={accountScope}
                  onOpen={openFromPanel}
                />
                <span className="workspace-current-title" title={documentTitle}>
                  {documentTitle}
                </span>
                <div
                  aria-hidden={documentLoading || contentLayout !== 'document'}
                  style={{ visibility: documentLoading || contentLayout !== 'document' ? 'hidden' : 'visible' }}
                  className={`save-status save-status-${saveStatus}`}
                  aria-label="保存状态"
                  aria-live="polite"
                  title={saveStatusDescription ?? (saveStatus === 'saved' ? '修改已保存到服务器' : saveLabel)}
                >
                  {onSaveStatusClick === undefined || saveStatus === 'saved' ? (
                    <>
                      <SaveIcon aria-hidden="true" size={15} weight="bold" />
                      <span>{saveLabel}</span>
                    </>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="save-status-trigger"
                      type="button"
                      aria-label={saveLabel}
                      onClick={onSaveStatusClick}
                    >
                      <SaveIcon aria-hidden="true" size={15} weight="bold" />
                      <span>{saveLabel}</span>
                    </Button>
                  )}
                </div>
                <span className="mobile-document-title" title={documentTitle}>
                  {documentTitle}
                </span>
              </div>
              {!isNarrowViewport && viewMode !== undefined && onViewModeChange && !documentLoading && (
                <SegmentedControl
                  label="页面模式"
                  value={viewMode}
                  className="view-mode-switch shrink-0 rounded-[8px] border border-solid border-subtle p-0.5"
                  items={(['browse', 'edit'] as const).map(candidate => ({
                    value: candidate,
                    label: candidate === 'browse' ? '浏览' : '编辑',
                    ariaDisabled: candidate === viewMode || viewModeSwitchLockedReason !== undefined,
                    title:
                      candidate === viewMode
                        ? undefined
                        : (viewModeSwitchLockedReason ?? `切换到${candidate === 'browse' ? '浏览' : '编辑'}模式`),
                    className: 'view-mode-option min-w-11',
                  }))}
                  onPointerDown={event => event.preventDefault()}
                  onChange={candidate => {
                    if (!viewModeSwitchLockedReason) preserveReadingAnchor(() => onViewModeChange(candidate));
                  }}
                />
              )}
              {isNarrowViewport ? (
                <details
                  ref={mobileActions}
                  className="mobile-page-actions"
                  onKeyDown={event => {
                    if (
                      event.key === 'Escape' &&
                      !event.nativeEvent.isComposing &&
                      !event.defaultPrevented &&
                      !(
                        event.target instanceof Element &&
                        event.target.closest('[role="dialog"], dialog, [role="menu"]')
                      )
                    ) {
                      event.preventDefault();
                      closeMobileActions();
                      event.currentTarget.querySelector('summary')?.focus();
                    }
                  }}
                >
                  <summary
                    aria-label="更多页面操作"
                    title="页面操作"
                    className="icon-button p-0"
                    onMouseDown={event => event.preventDefault()}
                  >
                    <DotsThreeIcon size={22} aria-hidden="true" />
                  </summary>
                  <div className="mobile-page-actions-menu">
                    {viewMode !== undefined && onViewModeChange && !documentLoading && (
                      <Button
                        variant="ghost"
                        size="sm"
                        type="button"
                        disabled={!!viewModeSwitchLockedReason}
                        title={viewModeSwitchLockedReason}
                        onPointerDown={event => event.preventDefault()}
                        onClick={() => {
                          closeMobileActions();
                          preserveReadingAnchor(() => onViewModeChange(viewMode === 'browse' ? 'edit' : 'browse'));
                        }}
                      >
                        {viewMode === 'browse' ? '编辑页面' : '完成编辑，返回浏览'}
                      </Button>
                    )}
                    {accountScope && currentDocumentId && (
                      <div className="mobile-favorite-action">
                        <FavoriteButton
                          workspaceId={accountScope}
                          documentId={currentDocumentId}
                          disabled={documentLoading}
                        />
                        <span>收藏页面</span>
                      </div>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      ref={agentTrigger}
                      type="button"
                      aria-label="助手"
                      hidden={!legacyAgentEnabled}
                      style={legacyAgentEnabled ? undefined : { display: 'none' }}
                      aria-expanded={agentOpen}
                      onClick={() => {
                        closeMobileActions();
                        if (agentOpen) closeAgent();
                        else openAgent();
                      }}
                    >
                      <SparkleIcon size={18} aria-hidden="true" />
                      {agentOpen ? '关闭助手' : '打开助手'}
                    </Button>
                    {personalAgentEnabled() ? (
                      <Button variant="ghost" size="sm" className="min-h-11" onClick={() => setPersonalOpen(true)}>
                        个人 Agent
                      </Button>
                    ) : null}
                    {contentLayout === 'document' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="context-reveal"
                        type="button"
                        aria-label={contextOpen ? '收起页面详情' : '展开页面详情'}
                        onClick={() => {
                          closeMobileActions();
                          if (contextOpen) collapseContext();
                          else expandContext();
                        }}
                      >
                        <ListBulletsIcon size={18} aria-hidden="true" />
                        页面详情
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      type="button"
                      onClick={() => {
                        closeMobileActions();
                        openShortcuts();
                      }}
                    >
                      键盘快捷键
                    </Button>
                    <div className="mobile-document-operation">
                      <WorkspacePageAction documentId={currentDocumentId} fallback={currentPageAction} />
                    </div>
                  </div>
                </details>
              ) : (
                <>
                  {accountScope &&
                    currentDocumentId &&
                    (documentLoading || (hasDocumentContent ?? documentContent !== undefined)) && (
                      <FavoriteButton
                        workspaceId={accountScope}
                        documentId={currentDocumentId}
                        disabled={documentLoading}
                      />
                    )}
                  <Button
                    variant="ghost"
                    size="sm"
                    ref={agentTrigger}
                    className="agent-reveal"
                    type="button"
                    aria-label="助手"
                    hidden={!legacyAgentEnabled}
                    style={legacyAgentEnabled ? undefined : { display: 'none' }}
                    title={agentOpen ? '关闭助手' : '打开助手'}
                    aria-expanded={agentOpen}
                    onClick={agentOpen ? closeAgent : openAgent}
                  >
                    <SparkleIcon size={19} weight={agentOpen ? 'fill' : 'regular'} aria-hidden="true" />
                    <span>AI 助手</span>
                  </Button>
                  {personalAgentEnabled() ? (
                    <Button variant="ghost" size="sm" className="min-h-11" onClick={() => setPersonalOpen(true)}>
                      个人 Agent
                    </Button>
                  ) : null}
                  {contentLayout === 'document' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="icon-button p-0 context-reveal"
                      type="button"
                      aria-label={contextOpen ? '收起页面详情' : '展开页面详情'}
                      title="页面详情"
                      aria-expanded={contextOpen}
                      onClick={contextOpen ? collapseContext : expandContext}
                    >
                      <ListBulletsIcon size={19} aria-hidden="true" />
                    </Button>
                  )}
                  <div className="flex shrink-0">
                    {documentLoading ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="icon-button p-0"
                        type="button"
                        aria-label="页面操作"
                        disabled
                      >
                        <DotsThreeIcon size={20} aria-hidden="true" />
                      </Button>
                    ) : (
                      <WorkspacePageAction documentId={currentDocumentId} fallback={currentPageAction} />
                    )}
                  </div>
                  {!pagesOpen && <AccountMenu compact {...utilityActions} />}
                </>
              )}
            </div>
            <div className="editor-toolbar-host">
              {currentDocumentId || toolbarBinding ? (
                <FormatToolbarView
                  binding={!documentLoading && toolbarBinding?.documentId === currentDocumentId ? toolbarBinding : null}
                />
              ) : null}
            </div>
            <div
              className={`document-load-progress${documentLoading || documentPreparing ? ' is-pending' : ''}`}
              aria-hidden="true"
            >
              <span />
            </div>
          </header>

          {saveStatusDescription &&
            (saveStatus === 'offline' || saveStatus === 'conflict' || saveStatus === 'storage-error') && (
              <div className={`save-notice save-notice-${saveStatus}`} role="status">
                <span>{saveStatusDescription}</span>
                {onSaveStatusClick && (
                  <Button variant="ghost" size="sm" type="button" onClick={onSaveStatusClick}>
                    {saveStatus === 'conflict' ? '处理冲突' : '重试保存'}
                  </Button>
                )}
              </div>
            )}
          <article
            className={
              contentLayout === 'settings'
                ? 'settings-canvas w-full min-w-0'
                : contentLayout === 'home'
                  ? 'workspace-home-canvas mx-auto my-6 w-full min-w-0'
                  : contentLayout === 'collection'
                    ? 'collection-canvas mx-auto my-6 w-full min-w-0 max-w-[1440px]'
                    : `writing-canvas mx-auto mb-12 w-full min-w-0 ${readingWidth === 'wide' ? 'max-w-none' : 'max-w-[720px]'}`
            }
            data-reading-width={readingWidth}
            data-reading-font={readingFont}
            data-document-id={currentDocumentId}
            tabIndex={-1}
          >
            {contentLayout === 'document' && currentDocumentId && !documentLoading ? (
              <div className="document-paper-path">
                <DocumentBreadcrumbs
                  title={documentTitle}
                  api={api}
                  currentId={currentDocumentId}
                  workspaceId={accountScope}
                  onOpen={openFromPanel}
                />
                <span>文章</span>
              </div>
            ) : null}
            {contentLayout !== 'document' ? null : !documentLoading &&
              (onDocumentTitleChange === undefined || viewMode === 'browse') ? (
              <h1 className="mt-0 mb-6 py-[2px] text-[clamp(1.625rem,2.5vw,2rem)] font-semibold leading-[1.3] tracking-normal">
                {documentTitle}
              </h1>
            ) : (
              <DocumentTitleInput
                title={documentTitle}
                documentId={currentDocumentId}
                disabled={documentLoading || documentEditingDisabled}
                onCompositionChange={composing => {
                  setTitleComposing(composing);
                  onDocumentTitleCompositionChange?.(composing);
                }}
                onEnter={() => {
                  shellRef.current
                    ?.querySelector<HTMLElement>('.editor-slot [contenteditable="true"][role="textbox"]')
                    ?.focus();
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
              className="editor-slot min-h-64 text-base leading-[1.75] text-foreground"
            >
              {editor}
            </div>
          </article>
        </main>

        {personalOpen && personalAgentEnabled() ? (
          <ContextAgentSidebar
            document={
              currentDocumentId && documentRevision
                ? { id: currentDocumentId, title: documentTitle ?? '未命名文章', revision: documentRevision }
                : undefined
            }
            beforeConfirm={beforeAgentApply}
            onClose={() => setPersonalOpen(false)}
          />
        ) : null}
        {legacyAgentEnabled && agentMounted ? (
          <AgentPanel
            open={agentOpen}
            presentation={nativeMobile ? 'mobile-main' : undefined}
            onClose={closeAgent}
            currentDocumentId={currentDocumentId}
            documentTitle={documentTitle}
            documentRevision={documentRevision}
            documentContent={documentContent}
            saveStatus={saveStatus}
            onOpenDocument={onOpenDocument}
            beforeAgentApply={beforeAgentApply}
            prepareAgentEdit={prepareAgentEdit}
            onApplyingChange={onAgentApplyingChange}
            onApplied={() => {
              void queryClient?.invalidateQueries({
                predicate: query => workspaceContentQueryRoots.has(String(query.queryKey[0])),
              });
            }}
          />
        ) : null}
        <ContextPanel
          open={contextOpen}
          onCollapse={collapseContext}
          editorRoot={shellRef}
          documentId={documentLoading ? undefined : currentDocumentId}
          backlinks={backlinks}
          referenceTargets={referenceTargets}
          tagsApi={tagsApi}
          onOpenDocument={openFromPanel}
          content={documentContent}
          history={history}
          activeTab={selectedContextTab}
          onActiveTabChange={selectContextTab}
        />

        {nativeMobile && (
          <nav className="mobile-bottom-nav" aria-label="手机导航">
            <button
              type="button"
              aria-current={!agentOpen && contentLayout === 'collection' ? 'page' : undefined}
              onClick={() => {
                closeAgent();
                if (contentLayout !== 'collection') void openCaptures();
              }}
            >
              <TrayIcon size={22} aria-hidden="true" />
              <span>收集箱</span>
            </button>
            <button
              type="button"
              hidden={!legacyAgentEnabled}
              style={legacyAgentEnabled ? undefined : { display: 'none' }}
              aria-current={agentOpen ? 'page' : undefined}
              onClick={openAgent}
            >
              <SparkleIcon size={22} aria-hidden="true" />
              <span>Agent</span>
            </button>
            <button
              type="button"
              aria-current={!agentOpen && contentLayout !== 'collection' ? 'page' : undefined}
              onClick={() => {
                closeAgent();
                if (contentLayout === 'collection') void openWorkspaceHome();
              }}
            >
              <HouseIcon size={22} aria-hidden="true" />
              <span>知识库</span>
            </button>
          </nav>
        )}

        {shortcutsOpen && (
          <KeyboardShortcutsDialog
            onClose={() => {
              setShortcutsOpen(false);
              requestAnimationFrame(() => {
                const target = shortcutReturnFocus.current;
                if (target?.isConnected && (!target.checkVisibility || target.checkVisibility()))
                  target.focus({ preventScroll: true });
                else {
                  const triggers = shellRef.current?.querySelectorAll<HTMLElement>(
                    isNarrowViewport ? '.mobile-page-actions summary, .account-trigger' : '.account-trigger',
                  );
                  Array.from(triggers ?? [])
                    .find(element => !element.checkVisibility || element.checkVisibility())
                    ?.focus({ preventScroll: true });
                }
              });
            }}
          />
        )}
        {!searchMounted ? null : (
          <SearchDialog
            open={searchOpen}
            query={searchInput}
            workspaceId={accountScope}
            documentApi={api}
            tagsApi={tagsApi}
            api={searchApi}
            onOpen={() => {
              dispatchPanels({ type: 'search/open' });
            }}
            onQueryChange={query => {
              setSearchInput(query);
              onSearchQueryChange?.(query.length === 0 ? undefined : query);
            }}
            onClose={options => {
              dispatchPanels({ type: 'search/close' });
              setSearchInput('');
              if (options?.clearQuery !== false) {
                onSearchQueryChange?.(undefined);
              }
            }}
            onOpenCapture={openCaptures}
            onOpenDocument={async (documentId, blockId) => {
              await onOpenDocument?.(documentId, blockId);
            }}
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
        {!trashOpen ? null : (
          <TrashDialog open onClose={closeTrash} {...(trashApi === undefined ? {} : { api: trashApi })} />
        )}
      </div>
    </EditorToolbarHost.Provider>
  );
}
