import { useNavigate } from '@tanstack/react-router';
import { useLayoutEffect, useRef } from 'react';
import { getPlatform } from '../../platform/runtime';
import { useAccountId } from '../auth/account-scope';
import { WorkspaceAgentTrigger, WorkspaceAppFrame } from '../workspace/workspace-app-frame';
import { BlogSettings } from './blog-settings';

export function BlogPage({ initialTab }: { initialTab?: 'site' | 'posts' | 'tags' | undefined }) {
  const navigate = useNavigate();
  const owner = useAccountId();
  const viewKey = owner ? `${getPlatform().apiOrigin}:${owner}` : null;
  const scrollKey = viewKey ? `dontskb:blog-scroll:v1:${viewKey}` : null;
  const content = useRef<HTMLDivElement>(null);
  const pendingScroll = useRef<number | null>(null);
  useLayoutEffect(() => {
    const element = content.current;
    if (!element) return;
    let target = 0;
    try {
      target = scrollKey ? Number(sessionStorage.getItem(scrollKey)) || 0 : 0;
    } catch {
      /* optional view state */
    }
    pendingScroll.current = target > 0 ? target : null;
    const restore = () => {
      if (pendingScroll.current === null) return;
      element.scrollTop = pendingScroll.current;
      if (element.scrollTop >= pendingScroll.current) pendingScroll.current = null;
    };
    restore();
    const observer = new MutationObserver(restore);
    observer.observe(element, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      pendingScroll.current = null;
    };
  }, [scrollKey]);
  return (
    <WorkspaceAppFrame
      active="blog"
      settingsHref="/settings?returnTo=%2Fpublishing"
      onNavigate={href => void navigate({ href })}
    >
      <section aria-label="博客管理" className="flex min-h-0 min-w-0 flex-1 flex-col bg-kb-paper font-kb-ui text-kb-fg">
        <header className="hidden h-[46px] shrink-0 items-center justify-between border-0 border-b border-solid border-kb-line bg-kb-paper px-5 md:flex">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <span className="text-[13.5px] font-semibold text-kb-fg">博客管理</span>
            <span className="text-[12px] font-normal text-kb-fg-muted">站点资料 · 文章 · 标签</span>
          </div>
          <WorkspaceAgentTrigger />
        </header>
        <div
          ref={content}
          onWheel={() => {
            pendingScroll.current = null;
          }}
          onTouchStart={() => {
            pendingScroll.current = null;
          }}
          className="min-h-0 flex-1 overflow-y-auto bg-kb-paper px-6 py-6 [scroll-padding-bottom:6.5rem] max-sm:px-4 max-sm:py-4"
          onScroll={event => {
            if (!scrollKey || pendingScroll.current !== null) return;
            try {
              sessionStorage.setItem(scrollKey, String(event.currentTarget.scrollTop));
            } catch {
              /* optional view state */
            }
          }}
        >
          <BlogSettings key={owner} {...(viewKey ? { viewKey } : {})} {...(initialTab ? { initialTab } : {})} />
        </div>
      </section>
    </WorkspaceAppFrame>
  );
}
