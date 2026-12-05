import { backendData } from '@dontskb/api-client';
import type { QueryClient } from '@tanstack/react-query';
import type { useRouter } from '@tanstack/react-router';
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import type { PeekDocumentController } from '../documents/peek-document-context';
import type { ShellArea } from '../shell/sidebar';

export function usePeekDocumentState() {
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
  return { peekTarget, peekController, closePeek: () => setPeekTarget(null) };
}

export function resolveShellArea(contentLayout: string, pendingArea?: ShellArea | undefined): ShellArea {
  if (contentLayout === 'agent') return 'agent';
  if (contentLayout === 'collection') return 'captures';
  if (contentLayout === 'blog') return 'blog';
  if (contentLayout === 'settings') return 'settings';
  if (contentLayout === 'pending') return pendingArea ?? 'knowledge';
  return 'knowledge';
}

export function useWorkspaceSearchState(searchQuery: string | undefined, navigationDisabled: boolean) {
  const [searchInput, setSearchInput] = useState(searchQuery ?? '');
  const [searchMounted, setSearchMounted] = useState(searchQuery !== undefined);
  const searchSelection = useRef(false);
  const [searchOpen, setSearchOpen] = useState(searchQuery !== undefined);

  useEffect(() => {
    setSearchInput(searchQuery ?? '');
    if (searchQuery !== undefined) {
      setSearchMounted(true);
      setSearchOpen(true);
    }
  }, [searchQuery]);

  const openSearch = () => {
    if (navigationDisabled) return;
    setSearchMounted(true);
    setSearchOpen(true);
  };

  const resetSearchSelection = () => {
    const hadSelection = searchSelection.current;
    searchSelection.current = false;
    return hadSelection;
  };

  const markSearchSelection = () => {
    searchSelection.current = true;
  };

  return {
    searchInput,
    setSearchInput,
    searchMounted,
    searchOpen,
    setSearchOpen,
    openSearch,
    resetSearchSelection,
    markSearchSelection,
  };
}

export function useWorkspaceRightPanelMount({
  accountScope,
  documentLayout,
  agentPanelEnabled,
  contextOpen,
  agentOpen,
}: {
  accountScope?: string | undefined;
  documentLayout: boolean;
  agentPanelEnabled: boolean;
  contextOpen: boolean;
  agentOpen: boolean;
}) {
  const [visitedRightPanels, setVisitedRightPanels] = useState<{ details: boolean; agent: boolean }>({
    details: false,
    agent: false,
  });
  const previousAccountScopeRef = useRef(accountScope);
  const accountScopeChanged = previousAccountScopeRef.current !== accountScope;
  const effectiveVisitedPanels = accountScopeChanged ? { details: false, agent: false } : visitedRightPanels;
  const detailsMounted = documentLayout && (contextOpen || effectiveVisitedPanels.details);
  const agentMounted = agentPanelEnabled && (agentOpen || effectiveVisitedPanels.agent);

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

  return {
    detailsMounted,
    agentMounted,
    hasMountedRightPanel: detailsMounted || agentMounted,
  };
}

export function useHtmlWorkspaceOpener({
  router,
  queryClient,
  accountId,
  beforeWorkspaceNavigation,
}: {
  router: ReturnType<typeof useRouter> | null;
  queryClient: QueryClient | null | undefined;
  accountId?: string | undefined;
  beforeWorkspaceNavigation?: (() => Promise<boolean>) | undefined;
}) {
  const backendClient = useBackendClient();
  const [htmlWorkspace, setHtmlWorkspace] = useState<string | null>(null);
  const [htmlOpenError, setHtmlOpenError] = useState<string | null>(null);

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

  return {
    htmlWorkspace,
    htmlOpenError,
    closeHtmlWorkspace: () => setHtmlWorkspace(null),
    createHtml,
  };
}

export function useAutoFocusNewDocumentTitle({
  shellRef,
  currentDocumentId,
  documentLoading,
  documentPreparing,
  documentEditingDisabled,
  hasTitleChangeHandler,
  documentRevision,
  documentTitle,
}: {
  shellRef: RefObject<HTMLDivElement | null>;
  currentDocumentId?: string | undefined;
  documentLoading: boolean;
  documentPreparing: boolean;
  documentEditingDisabled: boolean;
  hasTitleChangeHandler: boolean;
  documentRevision?: number | undefined;
  documentTitle: string;
}) {
  const focusedCreation = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (
      !currentDocumentId ||
      focusedCreation.current === currentDocumentId ||
      documentLoading ||
      documentPreparing ||
      documentEditingDisabled ||
      !hasTitleChangeHandler ||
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
    shellRef,
    currentDocumentId,
    documentLoading,
    documentPreparing,
    documentEditingDisabled,
    hasTitleChangeHandler,
    documentRevision,
    documentTitle,
  ]);
}
