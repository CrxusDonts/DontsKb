import { QueryClientContext } from '@tanstack/react-query';
import { House } from 'lucide-react';
import { useContext } from 'react';
import { prefetchDocument } from '../../app/route-preload';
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
  onNavigate: (href: string) => void;
}
export function KnowledgeSidebar({ isHome, onNavigate, ...tree }: KnowledgeSidebarProps) {
  const queryClient = useContext(QueryClientContext);
  return (
    <div className="flex h-full min-h-0 flex-col gap-1 text-kb-fg">
      <a
        href="/"
        className={sidebarLinkClass}
        aria-current={isHome ? 'page' : undefined}
        onClick={event => navigateFromLink(event, '/', onNavigate)}
      >
        <House size={16} aria-hidden="true" />
        首页
      </a>
      {tree.workspaceId && (
        <FavoritePages
          workspaceId={tree.workspaceId}
          currentDocumentId={tree.currentDocumentId}
          onOpenDocument={tree.onOpenDocument}
          onPrefetchDocument={id => prefetchDocument(queryClient, tree.api, id)}
        />
      )}
      <PageTree {...tree} contextOnly onCollapse={() => {}} />
    </div>
  );
}
