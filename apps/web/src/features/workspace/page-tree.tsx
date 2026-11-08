import { CaretDownIcon, CaretLeftIcon, FileHtmlIcon, MagnifyingGlassIcon, NotePencilIcon } from '@phosphor-icons/react';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { Button } from '../../ui/button';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import type { DocumentApi } from '../documents/use-document';
import { useDocumentDisplayTitle } from '../navigation/document-display-title';
import { SortablePageTree } from './sortable-page-tree';
import { useDocumentTree } from './use-document-tree';
import './navigation-fidelity.css';

interface PageTreeProps {
  heading?: string;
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
  onCountChange,
}: {
  api: DocumentApi;
  workspaceId?: string | undefined;
  currentDocumentId?: string | undefined;
  onOpenDocument?: ((documentId: string) => void | Promise<void>) | undefined;
  onMoveDocument?: DocumentApi['moveDocument'] | undefined;
  onCreatePage?: ((parentId: string | null) => void) | undefined;
  createPageBusy?: boolean | undefined;
  onCountChange: (count: number) => void;
}) {
  const tree = useDocumentTree(api, workspaceId, onMoveDocument);
  const displayTitle = useDocumentDisplayTitle();
  useEffect(() => {
    if (!tree.isPending) onCountChange(tree.items.length);
  }, [tree.isPending, tree.items.length, onCountChange]);
  if (tree.isPending) {
    return <LoadingPlaceholder label="正在加载页面" list compact />;
  }

  return (
    <>
      <SortablePageTree
        items={tree.items.map(item => ({
          ...item,
          displayTitle: displayTitle(item.id, item.title, item.previewText ?? '', item.workspaceId),
        }))}
        currentDocumentId={currentDocumentId}
        onOpenDocument={onOpenDocument}
        onMoveDocument={tree.moveDocument}
        onCreatePage={onCreatePage}
        createPageBusy={createPageBusy}
      />
      {tree.error !== null ? (
        <p
          className="page-tree-error m-2 text-[0.8125rem] leading-relaxed text-danger [&_button]:ml-2 [&_button]:border-0 [&_button]:bg-transparent [&_button]:text-accent [&_button]:underline [&_button]:cursor-pointer"
          role="alert"
        >
          目录暂时无法更新。
          <Button type="button" onClick={tree.retry}>
            重试
          </Button>
        </p>
      ) : null}
      {tree.items.length === 0 && tree.error === null ? (
        <p className="page-tree-status m-2 text-[0.8125rem] leading-relaxed text-subtle">还没有页面，从新建开始。</p>
      ) : null}
      {tree.moveError === null ? null : (
        <p
          className="page-tree-error m-2 text-[0.8125rem] leading-relaxed text-danger [&_button]:ml-2 [&_button]:border-0 [&_button]:bg-transparent [&_button]:text-accent [&_button]:underline [&_button]:cursor-pointer"
          role="alert"
        >
          {tree.moveError}
        </p>
      )}
    </>
  );
}

export function PageTree({
  heading,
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
  const [pageCount, setPageCount] = useState<number>();
  const listId = useId();
  useEffect(() => {
    if (currentDocumentId) setExpanded(true);
  }, [currentDocumentId]);
  const creationMenu = useRef<HTMLDetailsElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.shiftKey || event.ctrlKey || event.deltaX !== 0 || scroll.scrollWidth <= scroll.clientWidth) return;
      event.preventDefault();
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scroll.clientWidth : 1;
      scroll.scrollLeft += event.deltaY * scale;
    };
    scroll.addEventListener('wheel', onWheel, { passive: false });
    return () => scroll.removeEventListener('wheel', onWheel);
  }, []);
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (creationMenu.current && !creationMenu.current.contains(event.target as Node))
        creationMenu.current.open = false;
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);
  return (
    <nav
      aria-hidden={hidden}
      inert={hidden}
      data-hidden={hidden}
      aria-label="页面列表"
      className="page-tree workspace-panel [@media(max-height:600px)]:overflow-y-auto sticky top-0 z-1 flex h-dvh min-w-0 flex-col border-0 border-r border-solid border-subtle surface-chrome px-3 pt-3 pb-3 text-foreground max-[719px]:fixed max-[719px]:inset-y-0 max-[719px]:left-0 max-[719px]:z-4 max-[719px]:w-[min(280px,calc(100vw-1rem))] max-[719px]:shadow-xl"
    >
      <div className="panel-heading flex shrink-0 items-center justify-between gap-2 min-h-9 px-2">
        <span className="workspace-identity flex min-w-0 items-center gap-2.5">
          {!heading && (
            <span
              className="workspace-monogram grid size-7 place-items-center rounded-lg border border-solid border-subtle bg-raised text-accent font-serif text-lg"
              aria-hidden="true"
            >
              D
            </span>
          )}
          <span className="workspace-brand-copy">
            <span className="workspace-name text-base font-semibold tracking-tight">{heading ?? 'DontsKb'}</span>
            <span className="workspace-brand-caption">个人知识工作区</span>
          </span>
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="icon-button p-0"
          type="button"
          aria-label="收起页面列表"
          onClick={onCollapse}
        >
          <CaretLeftIcon aria-hidden="true" size={18} weight="bold" />
        </Button>
      </div>

      <div className="panel-actions flex shrink-0 items-center gap-2 mt-6 mb-2">
        <Button
          className="utility-button flex min-h-9 flex-1 items-center gap-2.5 rounded-md border border-solid border-subtle bg-surface px-2.5 text-left text-[0.8125rem] text-muted cursor-pointer transition-colors hover:bg-hover hover:text-foreground disabled:cursor-default disabled:opacity-50 [@media(pointer:coarse)]:min-h-11"
          type="button"
          aria-label="搜索页面"
          onClick={onSearch}
        >
          <MagnifyingGlassIcon aria-hidden="true" size={16} />
          <span>搜索页面</span>
          <kbd
            className="sidebar-shortcut ml-auto text-[0.8125rem] text-subtle [font:inherit] [@media(pointer:coarse)]:hidden"
            aria-hidden="true"
          >
            ⌘ K
          </kbd>
        </Button>
      </div>
      <div className="page-create-actions relative flex flex-wrap shrink-0 gap-1 mb-4" aria-label="创建内容">
        <Button
          variant="primary"
          size="sm"
          className="page-create-primary min-h-9 min-w-0 flex-1 justify-start gap-2.5 px-2.5 text-[0.8125rem]"
          type="button"
          aria-label="新建文章"
          busy={createPageBusy}
          disabled={onCreatePage === undefined}
          title="在工作区顶层创建页面"
          onClick={() => onCreatePage?.(null)}
        >
          <NotePencilIcon aria-hidden="true" size={17} />
          <span>{createPageBusy ? '正在创建…' : '新建文章'}</span>
        </Button>
        {onCreateHtml ? (
          <details
            ref={creationMenu}
            className="relative"
            onBlur={event => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) event.currentTarget.open = false;
            }}
            onKeyDown={event => {
              if (event.key === 'Escape') {
                event.preventDefault();
                event.currentTarget.open = false;
                event.currentTarget.querySelector('summary')?.focus();
              }
            }}
          >
            <summary
              aria-label="更多新建方式"
              className="flex min-h-9 min-w-9 cursor-pointer list-none items-center justify-center rounded-lg border border-solid border-transparent bg-transparent text-muted hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus pointer-coarse:min-h-11 pointer-coarse:min-w-11 [&::-webkit-details-marker]:hidden"
            >
              <CaretDownIcon size={16} aria-hidden="true" />
            </summary>
            <div className="absolute right-0 top-full z-20 mt-1 w-52 rounded-xl border border-solid border-subtle bg-raised p-1.5 shadow-[var(--shadow-overlay)]">
              <Button
                type="button"
                disabled={createPageBusy}
                className="flex min-h-11 w-full items-center gap-2 rounded-lg border-0 bg-transparent px-3 text-left text-sm text-foreground hover:bg-hover disabled:opacity-50"
                onClick={() => {
                  if (creationMenu.current) creationMenu.current.open = false;
                  onCreateHtml();
                }}
              >
                <FileHtmlIcon size={18} aria-hidden="true" />
                导入 HTML
              </Button>
            </div>
          </details>
        ) : null}
        {createPageBusy ? (
          <span className="sr-only" role="status">
            正在创建页面…
          </span>
        ) : null}
        {createPageError ? (
          <p
            className="page-tree-error m-2 text-[0.8125rem] leading-relaxed text-danger [&_button]:ml-2 [&_button]:border-0 [&_button]:bg-transparent [&_button]:text-accent [&_button]:underline [&_button]:cursor-pointer"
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
          <Button
            className="tree-section-label flex w-full min-h-8 shrink-0 items-center gap-1.5 rounded-md border-0 bg-transparent px-2 text-left text-[0.8125rem] font-medium text-subtle cursor-pointer hover:bg-hover hover:text-foreground"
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
            <span>知识节点树</span>
            {pageCount !== undefined ? <span className="tree-section-count">{pageCount}</span> : null}
          </Button>
          <div
            ref={scrollRef}
            id={listId}
            hidden={!expanded}
            className="page-tree-scroll [@media(max-height:600px)]:min-h-24 min-h-0 overflow-auto overscroll-contain pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden focus-visible:outline-offset-[-2px]"
            role="region"
            aria-label="页面树滚动区域"
            aria-description="可左右滑动查看完整标题；Shift 加滚轮或聚焦此区域后按 Alt 加左右方向键也可横向滚动。"
            tabIndex={0}
            onScroll={event => {
              event.currentTarget.dataset.scrolled = String(event.currentTarget.scrollLeft > 0);
            }}
            onKeyDown={event => {
              if (event.target !== event.currentTarget || !event.altKey) return;
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              event.currentTarget.scrollLeft += event.key === 'ArrowRight' ? 80 : -80;
            }}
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
                onCountChange={setPageCount}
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
