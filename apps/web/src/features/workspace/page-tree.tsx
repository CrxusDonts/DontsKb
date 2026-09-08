import {
  CaretDown,
  CaretLeft,
  MagnifyingGlass,
  NotePencil,
} from '@phosphor-icons/react';
import { type ReactNode, useId, useState } from 'react';

import type { DocumentApi } from '../documents/use-document';
import { SortablePageTree } from './sortable-page-tree';
import { useDocumentTree } from './use-document-tree';

interface PageTreeProps {
  hidden?: boolean;
  resizeHandle?: ReactNode;
  footer?: ReactNode;
  favorites?: ReactNode;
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
  onCreatePage,
  createPageBusy,
}: {
  api: DocumentApi;
  workspaceId?: string | undefined;
  currentDocumentId?: string | undefined;
  onOpenDocument?: ((documentId: string) => void | Promise<void>) | undefined;
  onMoveDocument?: DocumentApi['moveDocument'] | undefined;
  onCreatePage?: ((parentId: string | null) => void) | undefined;
  createPageBusy?: boolean | undefined;
}) {
  const tree = useDocumentTree(api, workspaceId, onMoveDocument);
  if (tree.isPending) {
    return <p className="page-tree-status" role="status">正在加载页面…</p>;
  }

  return (
    <>
      <SortablePageTree
        items={tree.items}
        currentDocumentId={currentDocumentId}
        onOpenDocument={onOpenDocument}
        onMoveDocument={tree.moveDocument}
        onCreatePage={onCreatePage}
        createPageBusy={createPageBusy}
      />
      {tree.error !== null ? <p className="page-tree-error" role="alert">目录暂时无法更新。<button type="button" onClick={tree.retry}>重试</button></p> : null}
      {tree.items.length === 0 && tree.error === null ? <p className="page-tree-status">还没有页面，从新建开始。</p> : null}
      {tree.moveError === null ? null : <p className="page-tree-error" role="alert">{tree.moveError}</p>}
    </>
  );
}

export function PageTree({
  hidden = false,
  resizeHandle,
  footer,
  favorites,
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
    <nav hidden={hidden} aria-label="页面列表" className="page-tree workspace-panel">
      <div className="panel-heading">
        <span className="workspace-identity"><span className="workspace-monogram" aria-hidden="true">D</span><span className="workspace-name">DontsKb</span></span>
        <button className="icon-button" type="button" aria-label="收起页面列表" onClick={onCollapse}>
          <CaretLeft aria-hidden="true" size={18} weight="bold" />
        </button>
      </div>

      <div className="panel-actions">
        <button className="utility-button" type="button" aria-label="搜索页面" onClick={onSearch}>
          <MagnifyingGlass aria-hidden="true" size={16} />
          <span>搜索页面</span><kbd className="sidebar-shortcut" aria-hidden="true">⌘ K</kbd>
        </button>
      </div>
      <div className="page-create-actions" aria-label="新建页面">
        <button
          className="utility-button"
          type="button"
          aria-label="新建页面"
          disabled={createPageBusy || onCreatePage === undefined}
          title="在工作区顶层创建页面"
          onClick={() => onCreatePage?.(null)}
        >
          <NotePencil aria-hidden="true" size={17} />
          <span>{createPageBusy ? '正在创建…' : '新建页面'}</span>
        </button>
        {createPageBusy ? <span className="sr-only" role="status">正在创建页面…</span> : null}
        {createPageError ? <p className="page-tree-error" role="alert">{createPageError}</p> : null}
      </div>

      {favorites}
      <div className="tree-section">
        <button className="tree-section-label" type="button" aria-label={expanded ? '折叠工作区页面' : '展开工作区页面'} aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(value => !value)}>
          <CaretDown aria-hidden="true" size={14} weight="bold" style={{ transform: expanded ? undefined : 'rotate(-90deg)' }} />
          <span>页面</span><span className="tree-section-caption" aria-hidden="true">个人工作区</span>
        </button>
        <div id={listId} hidden={!expanded} className="page-tree-scroll" role="region" aria-label="页面树滚动区域" tabIndex={0}>
          {api === undefined
            ? <ul className="page-list" role="tree" aria-label="工作区页面" />
            : (
              <ConnectedPageTree
                api={api}
                workspaceId={workspaceId}
                currentDocumentId={currentDocumentId}
                onOpenDocument={onOpenDocument}
                onMoveDocument={onMoveDocument}
                onCreatePage={onCreatePage}
                createPageBusy={createPageBusy}
              />
            )}
        </div>
      </div>
      {footer}
      {resizeHandle}
    </nav>
  );
}
