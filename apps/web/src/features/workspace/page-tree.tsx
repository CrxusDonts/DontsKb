import {
  CaretDown,
  CaretLeft,
  DotsThree,
  MagnifyingGlass,
  Plus,
} from '@phosphor-icons/react';

import type { DocumentApi } from '../documents/use-document';
import { SortablePageTree } from './sortable-page-tree';
import { useDocumentTree } from './use-document-tree';

interface PageTreeProps {
  onCollapse: () => void;
  onSearch?: (() => void) | undefined;
  api?: DocumentApi | undefined;
  workspaceId?: string | undefined;
  currentDocumentId?: string | undefined;
  onOpenDocument?: ((documentId: string) => void | Promise<void>) | undefined;
  onMoveDocument?: DocumentApi['moveDocument'] | undefined;
  onCreatePage?: ((parentId: string | null) => void) | undefined;
  createPageBusy?: boolean | undefined;
}

function ConnectedPageTree({
  api,
  workspaceId,
  currentDocumentId,
  onOpenDocument,
  onMoveDocument,
}: {
  api: DocumentApi;
  workspaceId?: string | undefined;
  currentDocumentId?: string | undefined;
  onOpenDocument?: ((documentId: string) => void | Promise<void>) | undefined;
  onMoveDocument?: DocumentApi['moveDocument'] | undefined;
}) {
  const tree = useDocumentTree(api, workspaceId, onMoveDocument);
  if (tree.isPending) {
    return <p className="page-tree-status" role="status">正在加载页面…</p>;
  }
  if (tree.error !== null) {
    return <p className="page-tree-status" role="alert">无法加载页面。</p>;
  }
  return (
    <>
      <SortablePageTree
        items={tree.items}
        currentDocumentId={currentDocumentId}
        onOpenDocument={onOpenDocument}
        onMoveDocument={tree.moveDocument}
      />
      {tree.moveError === null ? null : <p className="page-tree-error" role="alert">{tree.moveError}</p>}
    </>
  );
}

export function PageTree({
  onCollapse,
  onSearch,
  api,
  workspaceId,
  currentDocumentId,
  onOpenDocument,
  onMoveDocument,
  onCreatePage,
  createPageBusy = false,
}: PageTreeProps) {
  return (
    <nav aria-label="Pages" className="page-tree workspace-panel">
      <div className="panel-heading">
        <span className="workspace-name">DontsKb</span>
        <button className="icon-button" type="button" aria-label="Collapse pages" onClick={onCollapse}>
          <CaretLeft aria-hidden="true" size={18} weight="bold" />
        </button>
      </div>

      <div className="panel-actions">
        <button className="utility-button" type="button" aria-label="Search pages" onClick={onSearch}>
          <MagnifyingGlass aria-hidden="true" size={16} />
          <span>Search</span>
        </button>
        <button
          className="icon-button"
          type="button"
          aria-label="Create new page"
          disabled={createPageBusy || onCreatePage === undefined}
          onClick={() => onCreatePage?.(currentDocumentId ?? null)}
        >
          <Plus aria-hidden="true" size={18} weight="bold" />
        </button>
      </div>

      <div className="tree-section">
        <button className="tree-section-label" type="button" aria-label="Toggle workspace pages" aria-expanded="true">
          <CaretDown aria-hidden="true" size={14} weight="bold" />
          <span>Workspace</span>
          <DotsThree aria-hidden="true" size={18} />
        </button>
        {api === undefined
          ? <ul className="page-list" aria-label="Workspace pages" />
          : (
            <ConnectedPageTree
              api={api}
              workspaceId={workspaceId}
              currentDocumentId={currentDocumentId}
              onOpenDocument={onOpenDocument}
              onMoveDocument={onMoveDocument}
            />
          )}
      </div>
    </nav>
  );
}
