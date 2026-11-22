import { Button, IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { QueryClientContext } from '@tanstack/react-query';
import { LoaderCircle, Plus } from 'lucide-react';
import { type MouseEvent, useContext, useEffect, useRef } from 'react';
import { prefetchDocument } from '../../../app/route-preload';
import type { DocumentApi } from '../../documents/use-document';
import { useDocumentDisplayTitle } from '../../navigation/document-display-title';
import { SortablePageTree } from './sortable-page-tree';
import { useDocumentTree } from './use-document-tree';

export interface PageTreeProps {
  allDocsHref?: string | undefined;
  isAllDocs?: boolean | undefined;
  onPreloadAllDocs?: (() => void) | undefined;
  onNavigateAllDocs?: ((event: MouseEvent<HTMLAnchorElement>) => void) | undefined;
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
  const queryClient = useContext(QueryClientContext);
  const displayTitle = useDocumentDisplayTitle();
  if (tree.isPending) {
    return (
      <div role="status" aria-label="正在加载页面" aria-busy="true" className="grid gap-1.5 px-2 py-1">
        <span className="sr-only">正在加载页面</span>
        {[82, 66, 90, 58, 74].map((width, row) => (
          <div key={row} className={row === 1 || row === 4 ? 'flex h-7 items-center pl-4' : 'flex h-7 items-center'}>
            <Skeleton className="h-3 rounded-full bg-kb-subtle" style={{ width: `${width}%` }} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <>
      <SortablePageTree
        items={tree.items.map(item => ({
          ...item,
          displayTitle: displayTitle(item.id, item.title, item.previewText ?? '', item.ownerId ?? item.workspaceId),
        }))}
        currentDocumentId={currentDocumentId}
        onOpenDocument={onOpenDocument}
        onPrefetchDocument={documentId => prefetchDocument(queryClient, api, documentId)}
        onMoveDocument={tree.moveDocument}
        onCreatePage={onCreatePage}
        createPageBusy={createPageBusy}
      />
      {tree.error !== null ? (
        <p
          className="page-tree-error m-2 text-[0.8125rem] leading-relaxed text-kb-danger [&_button]:ml-2 [&_button]:border-0 [&_button]:bg-transparent [&_button]:text-kb-primary [&_button]:underline [&_button]:cursor-pointer"
          role="alert"
        >
          目录暂时无法更新。
          <Button type="button" onClick={tree.retry}>
            重试
          </Button>
        </p>
      ) : null}
      {tree.items.length === 0 && tree.error === null ? (
        <p className="page-tree-status m-2 text-[0.8125rem] leading-relaxed text-kb-fg-muted">
          还没有页面，从新建开始。
        </p>
      ) : null}
      {tree.moveError === null ? null : (
        <p
          className="page-tree-error m-2 text-[0.8125rem] leading-relaxed text-kb-danger [&_button]:ml-2 [&_button]:border-0 [&_button]:bg-transparent [&_button]:text-kb-primary [&_button]:underline [&_button]:cursor-pointer"
          role="alert"
        >
          {tree.moveError}
        </p>
      )}
    </>
  );
}

export function PageTree({
  allDocsHref,
  isAllDocs = false,
  onPreloadAllDocs,
  onNavigateAllDocs,
  api,
  workspaceId,
  currentDocumentId,
  onOpenDocument,
  onMoveDocument,
  onCreatePage,
  createPageBusy = false,
  createPageError,
}: PageTreeProps) {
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

  return (
    <section aria-label="页面" className="flex min-h-0 flex-1 flex-col text-kb-fg">
      <div className="flex h-7 items-center justify-between px-2.5">
        <h2 className="m-0 text-[11px] font-medium tracking-[0.02em] text-kb-fg-faint">页面</h2>
        <div className="flex items-center gap-0.5">
          {allDocsHref && (
            <a
              href={allDocsHref}
              aria-label="全部文档"
              aria-current={isAllDocs ? 'page' : undefined}
              className={cn(
                'inline-flex h-6 items-center rounded-kb-menu-item px-1.5 text-[11px] font-normal text-kb-fg-muted no-underline transition-colors hover:bg-kb-hover hover:text-kb-fg focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-kb-ring',
                isAllDocs && 'bg-kb-tint/65 font-medium text-kb-fg',
              )}
              onMouseEnter={onPreloadAllDocs}
              onPointerDown={onPreloadAllDocs}
              onFocus={onPreloadAllDocs}
              onClick={onNavigateAllDocs}
            >
              全部
            </a>
          )}
          <TooltipProvider>
            <Tooltip content={createPageBusy ? '正在创建页面…' : '新建页面'} shortcut="⌘⌥N">
              <IconButton
                label="新建页面"
                size="sm"
                className="text-kb-fg-muted hover:bg-kb-hover hover:text-kb-fg"
                icon={
                  createPageBusy ? (
                    <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />
                  ) : (
                    <Plus aria-hidden="true" />
                  )
                }
                disabled={createPageBusy || !onCreatePage}
                aria-busy={createPageBusy}
                onClick={() => onCreatePage?.(null)}
              />
            </Tooltip>
          </TooltipProvider>
        </div>
      </div>
      {createPageBusy && (
        <span role="status" className="sr-only">
          正在创建页面…
        </span>
      )}
      {createPageError && (
        <p role="alert" className="mx-2.5 my-1 text-[12px] text-kb-danger">
          {createPageError}
        </p>
      )}
      <div
        ref={scrollRef}
        className="page-tree-scroll min-h-0 flex-1 overflow-auto overscroll-contain pb-2 [scrollbar-width:thin]"
        role="region"
        aria-label="页面树滚动区域"
        tabIndex={0}
        aria-description="可左右滑动查看完整标题；Shift 加滚轮或聚焦此区域后按 Alt 加左右方向键也可横向滚动。"
        onKeyDown={event => {
          if (event.target !== event.currentTarget || !event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key))
            return;
          event.preventDefault();
          event.currentTarget.scrollLeft += event.key === 'ArrowRight' ? 80 : -80;
        }}
      >
        {api ? (
          <ConnectedPageTree
            api={api}
            workspaceId={workspaceId}
            currentDocumentId={currentDocumentId}
            onOpenDocument={onOpenDocument}
            onMoveDocument={onMoveDocument}
            onCreatePage={onCreatePage}
            createPageBusy={createPageBusy}
          />
        ) : (
          <ul role="tree" aria-label="工作区页面" className="m-0 list-none p-0" />
        )}
      </div>
    </section>
  );
}
