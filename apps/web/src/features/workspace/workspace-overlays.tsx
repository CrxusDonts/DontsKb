import type { QueryClient } from '@tanstack/react-query';
import type { useRouter } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import type { DocumentTagsApi } from '../documents/tags/use-document-tags';
import type { DocumentApi } from '../documents/use-document';
import type { WorkspaceExportApi } from '../exports/export-api';
import type { WorkspaceImportApi } from '../imports/import-api';
import type { DocumentSearchApi } from '../search/use-document-search';
import type { PaletteCommand } from '../shell/command-palette';
import { DocumentUndoNotice } from '../trash/document-undo-notice';
import type { TrashApi } from '../trash/trash-api';

const PeekDocumentDialog = lazy(() =>
  import('../documents/peek-document-dialog').then(m => ({ default: m.PeekDocumentDialog })),
);
const ExportDialog = lazy(() => import('../exports/export-dialog').then(m => ({ default: m.ExportDialog })));
const HtmlPageDialog = lazy(() => import('../html/html-page-dialog').then(m => ({ default: m.HtmlPageDialog })));
const ImportDialog = lazy(() => import('../imports/import-dialog').then(m => ({ default: m.ImportDialog })));
const CommandPalette = lazy(() => import('../shell/command-palette').then(m => ({ default: m.CommandPalette })));

export interface WorkspaceOverlaysProps {
  exportDocumentId: string | null;
  onCloseExport: () => void;
  moreTriggerElement: HTMLButtonElement | null;
  beforeExport?: (() => Promise<void>) | undefined;
  exportDisabledReason?: string | undefined;
  exportApi?: WorkspaceExportApi | undefined;
  htmlWorkspace: string | null;
  onCloseHtml: () => void;
  htmlDocumentApi: DocumentApi;
  queryClient: QueryClient | null | undefined;
  router: ReturnType<typeof useRouter> | null;
  searchMounted: boolean;
  searchOpen: boolean;
  searchInput: string;
  onSearchInputChange: (query: string) => void;
  onSearchQueryChange?: ((query: string | undefined) => void) | undefined;
  onSearchOpenChange: (open: boolean) => void;
  onResetSearchSelection: () => boolean;
  onMarkSearchSelection: () => void;
  accountScope?: string | undefined;
  api?: DocumentApi | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  searchApi?: DocumentSearchApi | undefined;
  paletteCommands: PaletteCommand[];
  createPageWithTitle?: ((title: string) => void | Promise<void>) | undefined;
  onPeekDocument: (documentId: string, blockId?: string) => void;
  onNavigate: (href: string) => Promise<boolean>;
  onOpenDocument?: ((documentId: string, blockId?: string) => void | Promise<void>) | undefined;
  peekTarget: { documentId: string; blockId?: string | undefined } | null;
  onClosePeek: () => void;
  importOpen: boolean;
  onCloseImport: () => void;
  importApi?: WorkspaceImportApi | undefined;
  trashApi?: TrashApi | undefined;
}

export function WorkspaceOverlays({
  exportDocumentId,
  onCloseExport,
  moreTriggerElement,
  beforeExport,
  exportDisabledReason,
  exportApi,
  htmlWorkspace,
  onCloseHtml,
  htmlDocumentApi,
  queryClient,
  router,
  searchMounted,
  searchOpen,
  searchInput,
  onSearchInputChange,
  onSearchQueryChange,
  onSearchOpenChange,
  onResetSearchSelection,
  onMarkSearchSelection,
  accountScope,
  api,
  tagsApi,
  searchApi,
  paletteCommands,
  createPageWithTitle,
  onPeekDocument,
  onNavigate,
  onOpenDocument,
  peekTarget,
  onClosePeek,
  importOpen,
  onCloseImport,
  importApi,
  trashApi,
}: WorkspaceOverlaysProps) {
  return (
    <>
      {exportDocumentId && (
        <Suspense fallback={null}>
          <ExportDialog
            key={exportDocumentId}
            treeApi={htmlDocumentApi}
            api={exportApi}
            workspaceId={accountScope}
            initialDocumentIds={[exportDocumentId]}
            returnFocusTo={moreTriggerElement}
            beforeExport={beforeExport}
            disabledReason={exportDisabledReason}
            onClose={onCloseExport}
          />
        </Suspense>
      )}
      {htmlWorkspace && queryClient && router && (
        <Suspense fallback={null}>
          <HtmlPageDialog
            workspaceId={htmlWorkspace}
            api={htmlDocumentApi}
            onClose={onCloseHtml}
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
            onPeekDocument={onPeekDocument}
            onQueryChange={query => {
              onSearchInputChange(query);
              onSearchQueryChange?.(query.length ? query : undefined);
            }}
            onOpenChange={open => {
              onSearchOpenChange(open);
              if (!open) {
                onSearchInputChange('');
                if (!onResetSearchSelection()) onSearchQueryChange?.(undefined);
              }
            }}
            onOpenCapture={async id => {
              onMarkSearchSelection();
              await onNavigate('/captures/' + id);
            }}
            onOpenDocument={async (id, blockId) => {
              onMarkSearchSelection();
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
            onClose={onClosePeek}
            onPeekDocument={onPeekDocument}
            onOpenFullPage={async (id, blockId) => {
              if (onOpenDocument) await onOpenDocument(id, blockId);
              else await onNavigate(`/documents/${id}${blockId ? `?block=${encodeURIComponent(blockId)}` : ''}`);
            }}
          />
        </Suspense>
      )}
      {importOpen && (
        <Suspense fallback={null}>
          <ImportDialog open {...(importApi === undefined ? {} : { api: importApi })} onClose={onCloseImport} />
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
}
