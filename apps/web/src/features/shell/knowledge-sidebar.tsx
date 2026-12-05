import { cn } from '@dontskb/ui/kit/cn';
import { DisclosureBody } from '@dontskb/ui/kit/disclosure-body';
import { QueryClientContext, useQuery } from '@tanstack/react-query';
import { ChevronRight, Hash } from 'lucide-react';
import { useContext, useMemo, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { prefetchDocument, preloadAllDocsRoute } from '../../app/route-preload';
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
  isHome?: boolean | undefined;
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
        className="flex h-7 w-full cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2.5 text-left text-[12px] font-semibold text-kb-ink-2 transition-colors duration-(--kb-dur-fast) hover:bg-kb-hover hover:text-kb-ink focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-kb-ring"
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
          <span className="kb-tabular ml-auto text-[11px] font-normal text-kb-ink-3">{items.length}</span>
        )}
      </button>
      <DisclosureBody open={expanded}>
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
                    className={cn(sidebarLinkClass, 'h-8 pl-6 text-[13px]')}
                    aria-current={current ? 'page' : undefined}
                    onMouseEnter={preloadAllDocsRoute}
                    onPointerDown={preloadAllDocsRoute}
                    onFocus={preloadAllDocsRoute}
                    onClick={event => navigateFromLink(event, href, onNavigate)}
                  >
                    <Hash
                      size={13}
                      aria-hidden="true"
                      className={cn('shrink-0', current ? 'text-kb-amber' : 'text-kb-ink-2')}
                    />
                    <span className="truncate">{tag.name}</span>
                  </a>
                </li>
              );
            })
          )}
        </ul>
      </DisclosureBody>
    </section>
  );
}

export function KnowledgeSidebar({
  isHome: _isHome,
  isAllDocs = false,
  activeTag,
  tagsApi,
  onNavigate,
  ...tree
}: KnowledgeSidebarProps) {
  const queryClient = useContext(QueryClientContext);
  const allDocsCurrent = isAllDocs && !activeTag;
  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5 text-kb-fg">
      {tree.workspaceId && (
        <FavoritePages
          workspaceId={tree.workspaceId}
          currentDocumentId={tree.currentDocumentId}
          onOpenDocument={tree.onOpenDocument}
          onPrefetchDocument={id => prefetchDocument(queryClient, tree.api, id)}
        />
      )}
      <PageTree
        {...tree}
        allDocsHref="/all-docs"
        isAllDocs={allDocsCurrent}
        onPreloadAllDocs={preloadAllDocsRoute}
        onNavigateAllDocs={event => navigateFromLink(event, '/all-docs', onNavigate)}
      />
      {tree.workspaceId && queryClient !== null && (
        <SidebarTagsSection
          workspaceId={tree.workspaceId}
          isAllDocs={isAllDocs}
          activeTag={activeTag}
          tagsApi={tagsApi}
          onNavigate={onNavigate}
        />
      )}
    </div>
  );
}
