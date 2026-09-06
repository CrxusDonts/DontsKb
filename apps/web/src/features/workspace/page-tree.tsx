import {
  CaretDown,
  CaretLeft,
  MagnifyingGlass,
  Plus,
} from '@phosphor-icons/react';
import { useId, useState } from 'react';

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
  createPageError?: string | null | undefined;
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
  createPageError,
}: PageTreeProps) {
  const [expanded, setExpanded] = useState(true);
  const listId = useId();
  return (
    <nav aria-label="页面列表" className="page-tree workspace-panel">
      <div className="panel-heading">
        <span className="workspace-name">DontsKb</span>
        <button className="icon-button" type="button" aria-label="收起页面列表" onClick={onCollapse}>
          <CaretLeft aria-hidden="true" size={18} weight="bold" />
        </button>
      </div>

      <div className="panel-actions">
        <button className="utility-button" type="button" aria-label="搜索页面" onClick={onSearch}>
          <MagnifyingGlass aria-hidden="true" size={16} />
          <span>搜索</span>
        </button>
      </div>
      <div className="page-create-actions" aria-label="新建页面">
        <button
          className="utility-button"
          type="button"
          aria-label="新建顶层页面"
          disabled={createPageBusy || onCreatePage === undefined}
          title="在工作区顶层创建页面"
          onClick={() => onCreatePage?.(null)}
        >
          <Plus aria-hidden="true" size={18} weight="bold" />
          <span>新建顶层页面</span>
        </button>
        {currentDocumentId === undefined ? null : (
          <button className="utility-button" type="button" aria-label="新建子页面"
            title="在当前页面下创建子页面" disabled={createPageBusy || onCreatePage === undefined}
            onClick={() => onCreatePage?.(currentDocumentId)}>
            <Plus aria-hidden="true" size={18} />
            <span>新建子页面</span>
          </button>
        )}
        {createPageBusy ? <span className="page-tree-status" role="status">正在创建页面…</span> : null}
        {createPageError ? <p className="page-tree-error" role="alert">{createPageError}</p> : null}
      </div>

      <div className="tree-section">
        <button className="tree-section-label" type="button" aria-label={expanded ? '折叠工作区页面' : '展开工作区页面'} aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(value => !value)}>
          <CaretDown aria-hidden="true" size={14} weight="bold" style={{ transform: expanded ? undefined : 'rotate(-90deg)' }} />
          <span>工作区</span>
        </button>
        <div id={listId} hidden={!expanded}>
          {api === undefined
            ? <ul className="page-list" aria-label="工作区页面" />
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
      </div>
    </nav>
  );
}
