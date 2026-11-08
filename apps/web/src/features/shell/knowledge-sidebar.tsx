import { FileCode, House } from 'lucide-react';
import { Button } from '@dontskb/ui/kit/button';
import { FavoritePages } from '../navigation/favorite-pages';
import { PageTree, type PageTreeProps } from '../workspace/page-tree';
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
    | 'onCreateHtml'
  > {
  isHome: boolean;
  onNavigate: (href: string) => void;
}
export function KnowledgeSidebar({ isHome, onNavigate, ...tree }: KnowledgeSidebarProps) {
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
        />
      )}
      <PageTree {...tree} contextOnly onCollapse={() => {}} />
      {tree.onCreateHtml && (
        <Button variant="ghost" className="justify-start px-2.5 text-kb-fg-muted" onClick={tree.onCreateHtml}>
          <FileCode aria-hidden="true" />
          打开 HTML
        </Button>
      )}
    </div>
  );
}
