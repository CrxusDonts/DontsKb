import { useLayoutEffect, useRef, useState } from 'react';
import type { DocumentTreeItem } from '../documents/document-contract';
import type { DocumentDepartureGuard } from '../documents/editing/document-departure';
import type { WorkspaceShellProps } from './workspace-shell';

export interface DocumentNavigationProps
  extends Pick<WorkspaceShellProps, 'onOpenDocument' | 'onCreatePage' | 'createPageBusy'> {
  onDepartureGuardChange?: ((guard: DocumentDepartureGuard | undefined) => void) | undefined;
}

export function useDocumentPageNavigation({
  documentId,
  items,
  guardDeparture,
  onOpenDocument,
  onCreatePage,
  createPageBusy,
  onDepartureGuardChange,
}: DocumentNavigationProps & {
  documentId: string;
  items: readonly DocumentTreeItem[];
  guardDeparture: DocumentDepartureGuard;
}) {
  const [preparingCreation, setPreparingCreation] = useState(false);
  const creationInProgress = useRef(false);
  const pendingOpen = useRef<{ departure: Promise<boolean> } | null>(null);
  const [openingPage, setOpeningPage] = useState<string | null>(null);
  useLayoutEffect(
    () => () => {
      pendingOpen.current = null;
    },
    [],
  );
  useLayoutEffect(() => {
    onDepartureGuardChange?.(guardDeparture);
    return () => onDepartureGuardChange?.(undefined);
  }, [guardDeparture, onDepartureGuardChange]);

  const openDocument = async (nextDocumentId: string, blockId?: string) => {
    // Outline/search jumps within this editor do not leave the document. Keep
    // them usable while autosave, uploads or checkpoint requests are pending.
    if (nextDocumentId === documentId && blockId !== undefined) {
      pendingOpen.current = null;
      setOpeningPage(null);
      return onOpenDocument?.(nextDocumentId, blockId);
    }
    const request = { departure: pendingOpen.current?.departure ?? guardDeparture() };
    pendingOpen.current = request;
    const target = items.find(item => item.id === nextDocumentId);
    setOpeningPage(target?.title ? `正在打开「${target.title}」…` : '正在打开页面…');
    try {
      if ((await request.departure) && pendingOpen.current === request)
        return onOpenDocument?.(nextDocumentId, blockId);
    } finally {
      if (pendingOpen.current === request) {
        pendingOpen.current = null;
        setOpeningPage(null);
      }
    }
  };

  const createPage = async (parentId: string | null) => {
    if (creationInProgress.current || createPageBusy) return;
    creationInProgress.current = true;
    setPreparingCreation(true);
    try {
      if (await guardDeparture()) onCreatePage?.(parentId);
    } finally {
      creationInProgress.current = false;
      setPreparingCreation(false);
    }
  };

  const openCopy = async (copyId: string) => {
    if (!(await guardDeparture())) throw new Error('尚未离开原页面');
    await onOpenDocument?.(copyId);
  };
  return {
    openingPage,
    openDocument,
    openCopy,
    createPage: onCreatePage === undefined ? undefined : createPage,
    creating: preparingCreation || Boolean(createPageBusy),
  };
}
