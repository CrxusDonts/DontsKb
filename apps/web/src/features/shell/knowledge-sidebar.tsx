import { cn } from '@dontskb/ui/kit/cn';
import { QueryClientContext, useQuery } from '@tanstack/react-query';
import { ChevronRight, Files, Hash, House } from 'lucide-react';
import { useContext, useMemo, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { prefetchDocument, preloadAllDocsRoute, preloadWorkspaceRoute } from '../../app/route-preload';
import {
  createDocumentTagsApi,
  type DocumentTagsApi,
  workspaceTagsQueryKey,
} from '../documents/tags/use-document-tags';
import { FavoritePages } from '../navigation/favorite-pages';
import { PageTree, type PageTreeProps } from '../workspace/tree/page-tree';
import { navigateFromLink, sidebarLinkClass } from './area-nav';

export interface KnowledgeSidebarProps
  extends Pick<
    PageTreeProps,
    | 'api'
    | 'workspaceId'
    | 'currentDocumentId'
    | 'onOpenDocument'
    | 'onCreatePage'
    | 'createPageBusy'
    | 'createPageError'
    | 'onMoveDocument'
  > {
  isHome: boolean;
  isAllDocs?: boolean | undefined;
  activeTag?: string | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  onNavigate: (href: string) => void;
}

function SidebarTagsSection({
  workspaceId,
  isAllDocs,
  activeTag,
  tagsApi,
  onNavigate,
}: {
  workspaceId: string;
  isAllDocs: boolean;
  activeTag?: string | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  onNavigate: (href: string) => void;
}) {
  const backendClient = useBackendClient();
  const resolvedTagsApi = useMemo(() => tagsApi ?? createDocumentTagsApi(backendClient), [backendClient, tagsApi]);
  const [expanded, setExpanded] = useState(() => Boolean(activeTag));
  const tagsQuery = useQuery({
    queryKey: workspaceTagsQueryKey(''),
    queryFn: () => resolvedTagsApi.listWorkspaceTags(),
    enabled: Boolean(workspaceId) && expanded,
    staleTime: 30_000,
    retry: false,
  });

  const items = tagsQuery.data ?? [];
  const normalizedActiveTag = activeTag?.trim().toLocaleLowerCase();

  return (
    <section aria-label="标签" className="grid gap-0.5 py-0.5">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => {
          if (!expanded) preloadAllDocsRoute();
          setExpanded(current => !current);
        }}
        className="flex h-7 w-full cursor-pointer items-center gap-1 rounded-[8px] border-0 bg-transparent px-2 text-left text-[11.5px] font-medium text-kb-fg-muted transition-colors duration-(--kb-dur-fast) hover:bg-white/45 hover:text-kb-fg focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-kb-ring [[data-theme=dark]_&]:hover:bg-white/5"
      >
        <ChevronRight
          size={12}
          aria-hidden="true"
          className={cn(
            'shrink-0 transition-transform duration-150 ease-(--kb-ease-out) motion-reduce:transition-none',
            expanded && 'rotate-90',
          )}
        />
        <span>标签</span>
        {items.length > 0 && (
          <span className="ml-auto text-[11px] font-normal tabular-nums text-kb-fg-faint">{items.length}</span>
        )}
      </button>
      {expanded && (
        <ul className="m-0 grid list-none gap-0.5 p-0">
          {tagsQuery.isPending ? (
            <li className="px-5 py-1 text-[12px] text-kb-fg-faint">加载标签…</li>
          ) : tagsQuery.isError ? (
            <li className="px-5 py-1 text-[12px] text-kb-fg-faint">标签暂时不可用</li>
          ) : items.length === 0 ? (
            <li className="px-5 py-1 text-[12px] text-kb-fg-faint">暂无标签</li>
          ) : (
            items.map(tag => {
              const href = `/all-docs?tag=${encodeURIComponent(tag.normalizedName)}`;
              const current = isAllDocs && normalizedActiveTag === tag.normalizedName;
              return (
                <li key={tag.normalizedName} className="min-w-0">
                  <a
                    href={href}
                    className={cn(sidebarLinkClass, 'h-7 pl-5 text-[12.5px]')}
                    aria-current={current ? 'page' : undefined}
                    onMouseEnter={preloadAllDocsRoute}
                    onPointerDown={preloadAllDocsRoute}
                    onFocus={preloadAllDocsRoute}
                    onClick={event => navigateFromLink(event, href, onNavigate)}
                  >
                    <Hash size={13} aria-hidden="true" className="shrink-0 text-kb-fg-muted" />
                    <span className="truncate">{tag.name}</span>
                  </a>
                </li>
              );
            })
          )}
        </ul>
      )}
    </section>
  );
}

export function KnowledgeSidebar({
  isHome,
  isAllDocs = false,
  activeTag,
  tagsApi,
  onNavigate,
  ...tree
}: KnowledgeSidebarProps) {
  const queryClient = useContext(QueryClientContext);
  return (
    <div className="flex h-full min-h-0 flex-col gap-1 text-kb-fg">
      <a
        href="/"
        className={sidebarLinkClass}
        aria-current={isHome ? 'page' : undefined}
        onMouseEnter={preloadWorkspaceRoute}
        onPointerDown={preloadWorkspaceRoute}
        onFocus={preloadWorkspaceRoute}
        onClick={event => navigateFromLink(event, '/', onNavigate)}
      >
        <House size={16} aria-hidden="true" />
        首页
      </a>
      <a
        href="/all-docs"
        className={sidebarLinkClass}
        aria-current={isAllDocs && !activeTag ? 'page' : undefined}
        onMouseEnter={preloadAllDocsRoute}
        onPointerDown={preloadAllDocsRoute}
        onFocus={preloadAllDocsRoute}
        onClick={event => navigateFromLink(event, '/all-docs', onNavigate)}
      >
        <Files size={16} aria-hidden="true" />
        全部文档
      </a>
      {tree.workspaceId && (
        <FavoritePages
          workspaceId={tree.workspaceId}
          currentDocumentId={tree.currentDocumentId}
          onOpenDocument={tree.onOpenDocument}
          onPrefetchDocument={id => prefetchDocument(queryClient, tree.api, id)}
        />
      )}
      {tree.workspaceId && queryClient !== null && (
        <SidebarTagsSection
          workspaceId={tree.workspaceId}
          isAllDocs={isAllDocs}
          activeTag={activeTag}
          tagsApi={tagsApi}
          onNavigate={onNavigate}
        />
      )}
      <PageTree {...tree} contextOnly onCollapse={() => {}} />
    </div>
  );
}
