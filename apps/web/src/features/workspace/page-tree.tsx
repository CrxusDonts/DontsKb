import { CaretDownIcon, CaretLeftIcon, MagnifyingGlassIcon, NotePencilIcon } from '@phosphor-icons/react';
import { type ReactNode, useId, useState } from 'react';

import { Button } from '../../ui/button';
import type { DocumentApi } from '../documents/use-document';
import { SortablePageTree } from './sortable-page-tree';
import { useDocumentTree } from './use-document-tree';

interface PageTreeProps {
  hidden?: boolean;
  resizeHandle?: ReactNode;
  footer?: ReactNode;
  favorites?: ReactNode;
  navigation?: ReactNode;
  outline?: ReactNode;
  showOutline?: boolean;
  onCreateHtml?: (() => void) | undefined;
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
    return (
      <p className="page-tree-status m-2 text-xs leading-relaxed text-subtle" role="status">
        正在加载页面…
      </p>
    );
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
      {tree.error !== null ? (
        <p
          className="page-tree-error m-2 text-xs leading-relaxed text-danger [&_button]:ml-2 [&_button]:border-0 [&_button]:bg-transparent [&_button]:text-accent [&_button]:underline [&_button]:cursor-pointer"
          role="alert"
        >
          目录暂时无法更新。
          <button type="button" onClick={tree.retry}>
            重试
          </button>
        </p>
      ) : null}
      {tree.items.length === 0 && tree.error === null ? (
        <p className="page-tree-status m-2 text-xs leading-relaxed text-subtle">还没有页面，从新建开始。</p>
      ) : null}
      {tree.moveError === null ? null : (
        <p
          className="page-tree-error m-2 text-xs leading-relaxed text-danger [&_button]:ml-2 [&_button]:border-0 [&_button]:bg-transparent [&_button]:text-accent [&_button]:underline [&_button]:cursor-pointer"
          role="alert"
        >
          {tree.moveError}
        </p>
      )}
    </>
  );
}

export function PageTree({
  hidden = false,
  resizeHandle,
  footer,
  favorites,
  navigation,
  outline,
  showOutline = false,
  onCreateHtml,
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
    <nav
      aria-hidden={hidden}
      inert={hidden}
      data-hidden={hidden}
      aria-label="页面列表"
      className="page-tree workspace-panel [@media(max-height:600px)]:overflow-y-auto sticky top-0 z-1 flex h-dvh min-w-0 flex-col border-0 border-r border-solid border-subtle bg-panel px-3 pt-5 pb-3 text-foreground max-[719px]:fixed max-[719px]:inset-y-0 max-[719px]:left-0 max-[719px]:z-4 max-[719px]:w-[min(280px,calc(100vw-1rem))] max-[719px]:shadow-xl"
    >
      <div className="panel-heading flex shrink-0 items-center justify-between gap-2 min-h-9 px-2">
        <span className="workspace-identity flex min-w-0 items-center gap-2.5">
          <span
            className="workspace-monogram grid size-7 place-items-center rounded-lg border border-solid border-subtle bg-raised text-accent font-serif text-lg"
            aria-hidden="true"
          >
            D
          </span>
          <span className="workspace-name text-base font-semibold tracking-tight">DontsKb</span>
        </span>
        <button className="icon-button" type="button" aria-label="收起页面列表" onClick={onCollapse}>
          <CaretLeftIcon aria-hidden="true" size={18} weight="bold" />
        </button>
      </div>

      <div className="panel-actions flex shrink-0 items-center gap-2 mt-6 mb-2">
        <button
          className="utility-button flex min-h-9 flex-1 items-center gap-2.5 rounded-md border border-solid border-subtle bg-surface px-2.5 text-left text-[13px] text-muted cursor-pointer transition-colors hover:bg-hover hover:text-foreground disabled:cursor-default disabled:opacity-50 [@media(pointer:coarse)]:min-h-11"
          type="button"
          aria-label="搜索页面"
          onClick={onSearch}
        >
          <MagnifyingGlassIcon aria-hidden="true" size={16} />
          <span>搜索页面</span>
          <kbd
            className="sidebar-shortcut ml-auto text-[11px] text-subtle [font:inherit] [@media(pointer:coarse)]:hidden"
            aria-hidden="true"
          >
            ⌘ K
          </kbd>
        </button>
      </div>
      <div className="page-create-actions grid shrink-0 gap-1 mb-4" aria-label="新建页面">
        <Button
          variant="primary"
          size="sm"
          className="min-h-9 justify-start gap-2.5 px-2.5 text-[13px]"
          type="button"
          aria-label="新建页面"
          busy={createPageBusy}
          disabled={onCreatePage === undefined}
          title="在工作区顶层创建页面"
          onClick={() => onCreatePage?.(null)}
        >
          <NotePencilIcon aria-hidden="true" size={17} />
          <span>{createPageBusy ? '正在创建…' : '新建页面'}</span>
        </Button>
        {onCreateHtml ? (
          <Button size="sm" variant="ghost" className="justify-start" onClick={onCreateHtml}>
            保存 HTML
          </Button>
        ) : null}
        {createPageBusy ? (
          <span className="sr-only" role="status">
            正在创建页面…
          </span>
        ) : null}
        {createPageError ? (
          <p
            className="page-tree-error m-2 text-xs leading-relaxed text-danger [&_button]:ml-2 [&_button]:border-0 [&_button]:bg-transparent [&_button]:text-accent [&_button]:underline [&_button]:cursor-pointer"
            role="alert"
          >
            {createPageError}
          </p>
        ) : null}
      </div>

      {navigation}
      <div
        hidden={showOutline}
        className="page-navigation-content [@media(max-height:600px)]:min-h-32 min-h-0 flex-1 flex flex-col [&[hidden]]:hidden"
      >
        {favorites}
        <div className="tree-section flex min-h-0 flex-1 flex-col">
          <button
            className="tree-section-label flex w-full min-h-8 shrink-0 items-center gap-1.5 rounded-md border-0 bg-transparent px-2 text-left text-xs font-medium text-subtle cursor-pointer hover:bg-hover hover:text-foreground"
            type="button"
            aria-label={expanded ? '折叠工作区页面' : '展开工作区页面'}
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => setExpanded(value => !value)}
          >
            <CaretDownIcon
              aria-hidden="true"
              size={14}
              weight="bold"
              style={{ transform: expanded ? undefined : 'rotate(-90deg)' }}
            />
            <span>页面</span>
            <span className="tree-section-caption ml-auto text-[10px] font-normal" aria-hidden="true">
              个人工作区
            </span>
          </button>
          <div
            id={listId}
            hidden={!expanded}
            className="page-tree-scroll [@media(max-height:600px)]:min-h-24 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden focus-visible:outline-offset-[-2px]"
            role="region"
            aria-label="页面树滚动区域"
            tabIndex={0}
          >
            {api === undefined ? (
              <ul className="page-list mt-1 mb-0 list-none p-0" role="tree" aria-label="工作区页面" />
            ) : (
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
      </div>
      {showOutline ? outline : null}
      {footer}
      {resizeHandle}
    </nav>
  );
}
