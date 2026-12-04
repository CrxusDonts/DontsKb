import type { QueryClient } from '@tanstack/react-query';
import type { useRouter } from '@tanstack/react-router';
import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { documentNavigationTarget } from '../../app/document-navigation';
import { queryKeys } from '../../app/query-keys';
import { getPlatform } from '../../platform/runtime';
import { matchesMediaQuery } from '../../ui/use-media-query';
import type { DocumentApi } from '../documents/use-document';
import type { ShellLayoutAction } from '../shell/shell-layout-state';
import {
  type ReadingFontPreference,
  type ReadingWidthPreference,
  readingWidthWillChangeEvent,
} from './reading-preference';
import { documentTreeQueryKey } from './tree/use-document-tree';

const readingReturnAnchorKey = 'dontskb:reading-return-anchor';

interface ScrollAnchor {
  blockId?: string;
  offset: number;
  scrollY: number;
}

export function useWorkspaceNavigation({
  shellRef,
  currentDocumentId,
  documentLoading,
  documentPreparing,
  readingWidth,
  readingFont,
  beforeWorkspaceNavigation,
  navigationDisabled = false,
  onNavigate,
  onOpenDocument: providedOpenDocument,
  dispatch,
  closePanel,
  router,
  queryClient,
  api,
}: {
  shellRef: RefObject<HTMLDivElement | null>;
  currentDocumentId: string | undefined;
  documentLoading: boolean;
  documentPreparing: boolean;
  readingWidth: ReadingWidthPreference;
  readingFont: ReadingFontPreference;
  beforeWorkspaceNavigation: (() => Promise<boolean>) | undefined;
  navigationDisabled?: boolean | undefined;
  onNavigate?: ((href: string) => void) | undefined;
  onOpenDocument: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
  dispatch: (action: ShellLayoutAction) => void;
  closePanel: () => void;
  router: ReturnType<typeof useRouter> | null;
  queryClient: QueryClient | null | undefined;
  api: DocumentApi;
}) {
  const nativeMobile = getPlatform().kind === 'mobile';
  const workspaceNavigationPending = useRef(false);
  const pendingWidthAnchor = useRef<ScrollAnchor | null>(null);

  const captureScrollAnchor = useCallback((): ScrollAnchor => {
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
  }, [shellRef]);

  const restoreScrollAnchor = useCallback(
    (anchor: ScrollAnchor) => {
      const main = shellRef.current?.querySelector<HTMLElement>('main');
      const restored = anchor.blockId
        ? main?.querySelector<HTMLElement>(`[data-blockid="${CSS.escape(anchor.blockId)}"]`)
        : undefined;
      if (restored) main?.scrollBy?.(0, restored.getBoundingClientRect().top - anchor.offset);
      else main?.scrollTo?.({ top: anchor.scrollY, behavior: 'instant' });
    },
    [shellRef],
  );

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
    if (!currentDocumentId || documentLoading || documentPreparing) return;
    const raw = globalThis.sessionStorage?.getItem(readingReturnAnchorKey);
    if (!raw) return;
    try {
      const saved = JSON.parse(raw) as ScrollAnchor & { documentId: string };
      if (saved.documentId !== currentDocumentId) return;
      globalThis.sessionStorage?.removeItem(readingReturnAnchorKey);
      requestAnimationFrame(() => restoreScrollAnchor(saved));
    } catch {
      globalThis.sessionStorage?.removeItem(readingReturnAnchorKey);
    }
  }, [currentDocumentId, documentLoading, documentPreparing, restoreScrollAnchor]);

  const navigate = async (href: string, beforeCommit?: () => void) => {
    if (navigationDisabled || workspaceNavigationPending.current) return false;
    if (beforeWorkspaceNavigation) {
      workspaceNavigationPending.current = true;
      let allowed = false;
      try {
        allowed = await beforeWorkspaceNavigation();
      } catch {
        // A failed departure checkpoint keeps the document mounted.
        return false;
      } finally {
        workspaceNavigationPending.current = false;
      }
      if (!allowed) return false;
    }
    try {
      beforeCommit?.();
      if (href.startsWith('/settings') && currentDocumentId) {
        globalThis.sessionStorage?.setItem(
          readingReturnAnchorKey,
          JSON.stringify({ documentId: currentDocumentId, ...captureScrollAnchor() }),
        );
      }
      if (onNavigate) {
        onNavigate(href);
        dispatch({ type: 'setDrawer', open: false });
        return true;
      }
      if (!router) return false;
      if (href === '/') await router.navigate({ to: '/', search: nativeMobile ? { home: 'knowledge' } : {} });
      else if (href === '/captures') await router.navigate({ to: '/captures' });
      else if (href === '/agent') await router.navigate({ to: '/agent', search: {} });
      else if (href === '/settings') {
        const current = new URL(window.location.href);
        const returnTo =
          current.pathname === '/settings' ? (current.searchParams.get('returnTo') ?? undefined) : current.pathname;
        await router.navigate({ to: '/settings', search: returnTo ? { returnTo } : {} });
      } else await router.navigate({ href });
      dispatch({ type: 'setDrawer', open: false });
      return true;
    } catch {
      return false;
    }
  };

  const utilityHref = (section: 'trash' | 'shortcuts') => {
    const current = new URL(window.location.href);
    const query = new URLSearchParams({ section });
    const returnTo = current.pathname === '/settings' ? current.searchParams.get('returnTo') : current.pathname;
    if (returnTo) query.set('returnTo', returnTo);
    return `/settings?${query.toString()}`;
  };

  const openSettings = (href = '/settings') => {
    void navigate(href);
  };
  const openShortcuts = () => void navigate(utilityHref('shortcuts'));
  const openTrash = () => void navigate(utilityHref('trash'));

  // The active document supplies its editing-session departure guard. Other areas share the router default.
  const onOpenDocument = useMemo(
    () =>
      providedOpenDocument ??
      (router
        ? async (id: string, blockId?: string) => {
            if (navigationDisabled) return;
            if (!beforeWorkspaceNavigation || (await beforeWorkspaceNavigation())) {
              await router.navigate(documentNavigationTarget(id, blockId));
            }
          }
        : onNavigate
          ? async (id: string, blockId?: string) => {
              if (navigationDisabled) return;
              if (!beforeWorkspaceNavigation || (await beforeWorkspaceNavigation())) {
                onNavigate(
                  '/documents/' + encodeURIComponent(id) + (blockId ? '?block=' + encodeURIComponent(blockId) : ''),
                );
              }
            }
          : undefined),
    [providedOpenDocument, router, onNavigate, navigationDisabled, beforeWorkspaceNavigation],
  );
  const openFromPanel =
    onOpenDocument === undefined
      ? undefined
      : async (id: string, blockId?: string) => {
          await onOpenDocument(id, blockId);
          dispatch({ type: 'setDrawer', open: false });
          if (!matchesMediaQuery('(min-width: 1180px)', true)) closePanel();
        };

  const createPageWithTitle =
    queryClient && onOpenDocument
      ? async (title: string) => {
          const trimmed = title.trim();
          if (!trimmed) return;
          if (beforeWorkspaceNavigation && !(await beforeWorkspaceNavigation())) return;
          const { createEmptyDocument } = await import('@dontskb/editor');
          const created = await api.createDocument({
            title: trimmed,
            content: createEmptyDocument(crypto.randomUUID()),
            parentId: null,
          });
          queryClient.setQueryData(queryKeys.documents.detail(created.id), created);
          void queryClient.invalidateQueries({ queryKey: documentTreeQueryKey });
          await onOpenDocument(created.id);
        }
      : undefined;

  return {
    navigate,
    utilityHref,
    openSettings,
    openShortcuts,
    openTrash,
    openDocument: onOpenDocument,
    openFromPanel,
    createPageWithTitle,
  };
}
