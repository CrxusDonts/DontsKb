import { AtmosphereBackdrop } from '@dontskb/ui/kit/atmosphere';
import { cn } from '@dontskb/ui/kit/cn';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { useLocation, useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { readInitialShellLayout } from '../features/shell/shell-layout-state';
import { LoadingPlaceholder } from '../ui/loading-placeholder';

export type RouteSkeletonVariant =
  | 'home'
  | 'all-docs'
  | 'document'
  | 'captures'
  | 'agent-hero'
  | 'agent-conversation'
  | 'blog'
  | 'settings';

const areaIndex: Record<RouteSkeletonVariant, number | null> = {
  home: 0,
  'all-docs': 0,
  document: 0,
  captures: 1,
  'agent-hero': 2,
  'agent-conversation': 2,
  blog: null,
  settings: null,
};

function SidebarSkeleton({ variant }: { variant: RouteSkeletonVariant }) {
  const active = areaIndex[variant];
  const hasContext =
    variant === 'home' ||
    variant === 'all-docs' ||
    variant === 'document' ||
    variant === 'captures' ||
    variant === 'agent-hero' ||
    variant === 'agent-conversation';

  return (
    <div className="flex h-full min-h-0 flex-col px-3 pt-3.5 pb-3">
      <div className="mb-3 flex h-8 shrink-0 items-center justify-between px-1.5">
        <div className="flex items-center gap-2">
          <Skeleton className="size-5 rounded-full bg-kb-amber/25" />
          <span className="font-kb-ui text-[16px] font-semibold tracking-[-0.015em] text-kb-ink">DontsApp</span>
        </div>
        <Skeleton className="size-7 rounded-full bg-kb-well" />
      </div>
      <Skeleton className="mb-3 h-9 w-full rounded-full bg-kb-well" />
      <div className="grid shrink-0 gap-0.5">
        {[56, 68, 52].map((width, index) => (
          <div
            key={index}
            className={cn('relative flex h-9 items-center gap-2.5 rounded-full px-3', active === index && 'bg-kb-well')}
          >
            <Skeleton className="size-4 shrink-0 rounded-full bg-kb-ink/12" />
            <Skeleton className="h-3 rounded-full bg-kb-ink/12" style={{ width }} />
          </div>
        ))}
      </div>
      {hasContext && (
        <>
          <div className="mx-2 my-3 h-[0.5px] shrink-0 bg-kb-hairline" />
          <div className="space-y-1.5 px-1.5 pt-1">
            {[86, 72, 92, 64, 78].map((percent, index) => (
              <div key={index} className={cn('flex h-7 items-center', index === 1 || index === 4 ? 'pl-4' : 'pl-1')}>
                <Skeleton className="h-3 rounded-full bg-kb-well" style={{ width: `${percent}%` }} />
              </div>
            ))}
          </div>
        </>
      )}
      <div className="mt-auto grid shrink-0 gap-1 border-t-[0.5px] border-kb-hairline pt-2.5">
        <div className="grid gap-0.5">
          <div className="flex h-8 items-center gap-2.5 px-3">
            <Skeleton className="size-4 rounded-full bg-kb-well" />
            <Skeleton className="h-3 w-14 rounded-full bg-kb-well" />
          </div>
          <div className="flex h-8 items-center gap-2.5 px-3">
            <Skeleton className="size-4 rounded-full bg-kb-well" />
            <Skeleton className="h-3 w-10 rounded-full bg-kb-well" />
          </div>
        </div>
        <div className="flex h-9 items-center gap-2 px-2 pt-1">
          <Skeleton className="size-6 rounded-full bg-kb-well" />
          <Skeleton className="h-3 w-20 rounded-full bg-kb-well" />
        </div>
      </div>
    </div>
  );
}

function HomeBodySkeleton() {
  return (
    <div className="mx-auto box-border grid w-full max-w-[1024px] gap-6 px-5 pt-5 pb-14 sm:px-6">
      <div className="space-y-2.5">
        <Skeleton className="h-4 w-28 rounded-full bg-kb-well" />
        <Skeleton className="h-16 w-36 rounded-kb-tile bg-kb-well" />
        <Skeleton className="h-5 w-52 rounded-full bg-kb-well" />
      </div>
      <div className="kb-glass-clear rounded-kb-hero-panel p-6">
        <Skeleton className="h-24 w-full rounded-kb-tile bg-kb-well/80" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map(tile => (
          <div
            key={tile}
            className="kb-glass-panel flex h-[76px] flex-col items-center justify-center gap-2 rounded-kb-tile"
          >
            <Skeleton className="size-5 rounded-full bg-kb-well" />
            <Skeleton className="h-3 w-12 rounded-full bg-kb-well" />
          </div>
        ))}
      </div>
      <div className="kb-glass-panel rounded-kb-panel py-1">
        {[0, 1, 2].map(row => (
          <div
            key={row}
            className="relative flex min-h-[62px] items-center gap-3 px-[18px] py-2.5 after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-[60px] after:h-[0.5px] after:bg-kb-hairline after:content-[''] last:after:hidden"
          >
            <Skeleton className="size-5 shrink-0 rounded-full bg-kb-well" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className={cn('h-3.5 rounded-full', row % 2 === 0 ? 'w-3/5' : 'w-2/5')} />
              <Skeleton className="h-2.5 w-1/4 rounded-full bg-kb-well" />
            </div>
            <Skeleton className="h-3 w-12 shrink-0 rounded-full bg-kb-well" />
          </div>
        ))}
      </div>
    </div>
  );
}

function DocumentBodySkeleton() {
  return (
    <div className="kb-reading-sheet mx-auto my-2 box-border w-[calc(100%-16px)] max-w-[780px] rounded-kb-hero-panel px-6 py-7 sm:my-3 sm:w-[calc(100%-32px)] md:px-12 md:py-10">
      <Skeleton className="mb-8 h-9 w-3/5 rounded-kb-ribbon" />
      <div className="space-y-4">
        <Skeleton className="h-3.5 w-11/12 rounded-full" />
        <Skeleton className="h-3.5 w-4/5 rounded-full" />
        <Skeleton className="h-3.5 w-3/4 rounded-full bg-kb-well" />
      </div>
      <Skeleton className="mt-10 mb-4 h-5 w-1/3 rounded-kb-ribbon" />
      <div className="space-y-4">
        <Skeleton className="h-3.5 w-full rounded-full" />
        <Skeleton className="h-3.5 w-5/6 rounded-full" />
        <Skeleton className="h-3.5 w-2/3 rounded-full bg-kb-well" />
      </div>
      <Skeleton className="mt-10 mb-4 h-5 w-2/5 rounded-kb-ribbon" />
      <div className="space-y-4">
        <Skeleton className="h-3.5 w-10/12 rounded-full" />
        <Skeleton className="h-3.5 w-1/2 rounded-full bg-kb-well" />
      </div>
    </div>
  );
}

export function CaptureCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="mt-1 h-3 w-12 rounded-full bg-kb-well" />
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="kb-glass-panel flex items-start gap-3 rounded-kb-panel p-4">
          <div className="min-w-0 flex-1 space-y-2.5">
            <Skeleton className={cn('h-4 rounded-full', index % 2 === 0 ? 'w-3/5' : 'w-2/5')} />
            <Skeleton className="h-3 w-11/12 rounded-full bg-kb-well" />
            <Skeleton className="h-3 w-4/6 rounded-full bg-kb-well" />
            <div className="flex items-center gap-2 pt-1">
              <Skeleton className="h-4 w-14 rounded-full bg-kb-well" />
              <Skeleton className="h-3 w-12 rounded-full bg-kb-well" />
            </div>
          </div>
          {index % 2 === 0 && <Skeleton className="size-[84px] shrink-0 rounded-kb-ribbon bg-kb-well" />}
        </div>
      ))}
    </div>
  );
}

function CapturesBodySkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-3 px-[18px] py-3">
        <Skeleton className="h-12 w-full rounded-kb-panel bg-kb-well" />
        <div className="flex items-center justify-end">
          <Skeleton className="h-8 w-full max-w-[280px] rounded-full bg-kb-well" />
        </div>
      </div>
      <div className="px-[18px] py-3">
        <CaptureCardsSkeleton count={4} />
      </div>
    </div>
  );
}

function AgentHeroBodySkeleton() {
  return (
    <div className="mx-auto my-auto flex w-full max-w-[700px] flex-col items-center px-4 pb-8 pt-4 sm:px-6 sm:pb-[8vh]">
      <Skeleton className="mb-3.5 size-10 rounded-full" />
      <Skeleton className="h-8 w-52 rounded-full" />
      <Skeleton className="mt-2.5 h-3.5 w-72 max-w-full rounded-full bg-kb-well" />
      <Skeleton className="mt-6 h-[116px] w-full rounded-kb-hero-panel bg-kb-well/80" />
      <div className="mt-4 grid w-full grid-cols-1 gap-3 sm:grid-cols-3">
        {[0, 1, 2].map(card => (
          <div key={card} className="kb-glass-panel rounded-kb-tile p-4">
            <Skeleton className="mb-2.5 size-7 rounded-full" />
            <Skeleton className="h-3.5 w-20 rounded-full" />
            <Skeleton className="mt-2 h-2.5 w-full rounded-full bg-kb-well" />
          </div>
        ))}
      </div>
    </div>
  );
}

function AgentConversationBodySkeleton() {
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[740px] flex-1 flex-col px-4 py-5">
      <div className="space-y-6">
        <div className="ml-auto w-3/5 max-w-[360px]">
          <Skeleton className="h-10 w-full rounded-kb-tile bg-kb-well" />
        </div>
        <div className="space-y-3 pt-2">
          <Skeleton className="h-3 w-24 rounded-full bg-kb-well" />
          <Skeleton className="h-3.5 w-11/12 rounded-full" />
          <Skeleton className="h-3.5 w-5/6 rounded-full" />
          <Skeleton className="h-3.5 w-3/5 rounded-full bg-kb-well" />
        </div>
      </div>
      <Skeleton className="mt-auto h-[104px] w-full shrink-0 rounded-kb-hero-panel bg-kb-well/80" />
    </div>
  );
}

function BlogBodySkeleton() {
  return (
    <div className="mx-auto w-full max-w-[760px] px-8 py-6 max-sm:px-4">
      <div className="mb-6 flex gap-2 border-b-[0.5px] border-kb-hairline pb-3">
        <Skeleton className="h-8 w-20 rounded-full" />
        <Skeleton className="h-8 w-20 rounded-full bg-kb-well" />
        <Skeleton className="h-8 w-16 rounded-full bg-kb-well" />
      </div>
      <div className="space-y-4">
        {[0, 1, 2].map(card => (
          <div key={card} className="kb-glass-panel space-y-3 rounded-kb-panel p-5">
            <Skeleton className="h-4 w-32 rounded-full" />
            <Skeleton className="h-9 w-full rounded-full bg-kb-well" />
            <Skeleton className="h-3 w-2/3 rounded-full bg-kb-well" />
          </div>
        ))}
      </div>
    </div>
  );
}

function SettingsBodySkeleton() {
  return (
    <div className="flex min-h-0 flex-1 max-[840px]:flex-col">
      <div className="w-[190px] shrink-0 space-y-1.5 p-3 max-[840px]:flex max-[840px]:w-full max-[840px]:gap-2 max-[840px]:space-y-0 max-[840px]:overflow-hidden">
        {[72, 88, 64, 96, 80, 72].map((width, index) => (
          <div
            key={index}
            className={cn('flex h-9 shrink-0 items-center rounded-full px-3', index === 0 && 'bg-kb-well')}
          >
            <Skeleton className="h-3 rounded-full" style={{ width }} />
          </div>
        ))}
      </div>
      <div className="min-w-0 flex-1 px-8 py-5.5 max-[840px]:px-5">
        <div className="max-w-[640px] space-y-6">
          <div className="space-y-2">
            <Skeleton className="h-7 w-28 rounded-full" />
            <Skeleton className="h-3.5 w-64 rounded-full bg-kb-well" />
          </div>
          {[0, 1].map(group => (
            <div key={group} className="kb-glass-panel rounded-kb-panel py-1">
              {[0, 1].map(row => (
                <div
                  key={row}
                  className="relative flex items-center justify-between gap-4 px-5 py-3.5 after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-5 after:h-[0.5px] after:bg-kb-hairline after:content-[''] last:after:hidden"
                >
                  <div className="w-2/3 space-y-2">
                    <Skeleton className="h-3.5 w-1/2 rounded-full" />
                    <Skeleton className="h-2.5 w-4/5 rounded-full bg-kb-well" />
                  </div>
                  <Skeleton className="h-7 w-14 shrink-0 rounded-full bg-kb-well" />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function AllDocsBodySkeleton() {
  return (
    <div className="mx-auto box-border w-full max-w-[1040px] px-6 pt-8 pb-12">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Skeleton className="h-9 w-32 rounded-full" />
          <Skeleton className="mt-2.5 h-3.5 w-24 rounded-full bg-kb-well" />
        </div>
        <Skeleton className="h-10 w-28 rounded-full" />
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-2.5">
        <Skeleton className="h-9 min-w-[200px] flex-1 rounded-full bg-kb-well" />
        <Skeleton className="h-8 w-36 rounded-full bg-kb-well" />
        <Skeleton className="h-8 w-16 rounded-full bg-kb-well" />
      </div>
      <div className="kb-glass-panel mt-6 rounded-kb-panel py-1">
        {[0, 1, 2, 3].map(row => (
          <div
            key={row}
            className="relative flex h-[60px] items-center gap-3 px-[18px] after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-[60px] after:h-[0.5px] after:bg-kb-hairline after:content-[''] last:after:hidden"
          >
            <Skeleton className="size-5 shrink-0 rounded-full bg-kb-well" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className={cn('h-3.5 rounded-full', row % 2 === 0 ? 'w-2/5' : 'w-1/3')} />
              <Skeleton className="h-2.5 w-1/4 rounded-full bg-kb-well" />
            </div>
            <Skeleton className="h-3 w-14 shrink-0 rounded-full bg-kb-well" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** 路由懒加载过渡外壳：严格复刻 Native 悬浮玻璃 AppShell，避免切页时侧栏/画布闪空跳变。 */
export function RouteShellSkeleton({
  variant,
  label = '正在切换页面…',
}: {
  variant: RouteSkeletonVariant;
  label?: string;
}) {
  const { sidebarCollapsed } = readInitialShellLayout();
  const hideDesktopTopBar = variant === 'settings' || variant === 'blog';
  const atmosphere = variant === 'home' || variant === 'agent-hero' ? 'scenic' : 'quiet';
  return (
    <div
      role="status"
      aria-label={label}
      aria-busy="true"
      className="relative isolate flex h-dvh box-border overflow-hidden bg-transparent font-kb-ui text-[13px] text-kb-ink"
    >
      <AtmosphereBackdrop variant={atmosphere} fixed={false} />
      <span className="sr-only">{label}</span>
      {!sidebarCollapsed && (
        <div className="kb-glass-panel my-3 ml-3 hidden w-[244px] shrink-0 overflow-hidden rounded-kb-panel md:block">
          <SidebarSkeleton variant={variant} />
        </div>
      )}
      <div className="workspace-main flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-transparent">
        <div
          data-route-skeleton-topbar
          className={cn(
            'flex h-[54px] shrink-0 items-center justify-between border-0 bg-transparent px-5',
            hideDesktopTopBar && 'md:hidden',
          )}
        >
          <Skeleton className="h-4 w-28 rounded-full bg-kb-well" />
          <div className="flex items-center gap-2">
            <Skeleton className="size-9 rounded-full bg-kb-well" />
            <Skeleton className="size-9 rounded-full bg-kb-well" />
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden max-md:pb-[calc(100px+env(safe-area-inset-bottom))]">
          {variant === 'home' && <HomeBodySkeleton />}
          {variant === 'all-docs' && <AllDocsBodySkeleton />}
          {variant === 'document' && <DocumentBodySkeleton />}
          {variant === 'captures' && <CapturesBodySkeleton />}
          {variant === 'agent-hero' && <AgentHeroBodySkeleton />}
          {variant === 'agent-conversation' && <AgentConversationBodySkeleton />}
          {variant === 'blog' && <BlogBodySkeleton />}
          {variant === 'settings' && <SettingsBodySkeleton />}
        </div>
      </div>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-center justify-center gap-2.5 px-5 pb-[calc(18px+env(safe-area-inset-bottom))] md:hidden">
        <div className="kb-glass-chrome flex h-[62px] max-w-[318px] flex-1 items-center justify-around rounded-full px-3">
          {[0, 1, 2].map(item => (
            <div key={item} className="flex flex-col items-center gap-1">
              <Skeleton className="size-5 rounded-full bg-kb-well" />
              <Skeleton className="h-2 w-7 rounded-full bg-kb-well" />
            </div>
          ))}
        </div>
        <div className="kb-glass-chrome flex size-[62px] shrink-0 items-center justify-center rounded-full">
          <Skeleton className="size-5 rounded-full bg-kb-well" />
        </div>
      </div>
    </div>
  );
}

export function HomeRoutePending() {
  return <RouteShellSkeleton variant="home" label="正在载入首页…" />;
}

export function AllDocsRoutePending() {
  return <RouteShellSkeleton variant="all-docs" label="正在载入全部文档…" />;
}

export function HomeInlinePending() {
  return (
    <div role="status" aria-label="正在载入首页…" aria-busy="true">
      <span className="sr-only">正在载入首页…</span>
      <HomeBodySkeleton />
    </div>
  );
}

export function AllDocsInlinePending() {
  return (
    <div role="status" aria-label="正在载入全部文档…" aria-busy="true">
      <span className="sr-only">正在载入全部文档…</span>
      <AllDocsBodySkeleton />
    </div>
  );
}

export function DocumentInlinePending() {
  return (
    <div className="kb-reading-sheet mx-auto my-2 w-[calc(100%-16px)] max-w-[780px] rounded-kb-hero-panel px-6 py-7 sm:my-3 sm:w-[calc(100%-32px)] md:px-12 md:py-10">
      <LoadingPlaceholder article label="正在加载文档…" />
    </div>
  );
}

export function CapturesInlinePending() {
  return (
    <div role="status" aria-label="正在载入收集箱…" aria-busy="true" className="flex min-h-0 flex-1 flex-col">
      <span className="sr-only">正在载入收集箱…</span>
      <CapturesBodySkeleton />
    </div>
  );
}

function resolveAgentInlinePending(searchStr: string) {
  const hasConversation = Boolean(new URLSearchParams(searchStr).get('c'));
  const label = hasConversation ? '正在载入对话…' : '正在载入 Agent…';
  return (
    <div role="status" aria-label={label} aria-busy="true" className="flex min-h-0 flex-1 flex-col">
      <span className="sr-only">{label}</span>
      {hasConversation ? <AgentConversationBodySkeleton /> : <AgentHeroBodySkeleton />}
    </div>
  );
}

export function AgentInlinePending() {
  return <SafeRouteLocation render={({ searchStr }) => resolveAgentInlinePending(searchStr)} />;
}

export function BlogInlinePending() {
  return (
    <div role="status" aria-label="正在载入博客…" aria-busy="true" className="flex min-h-0 flex-1 flex-col">
      <span className="sr-only">正在载入博客…</span>
      <BlogBodySkeleton />
    </div>
  );
}

export function SettingsInlinePending() {
  return (
    <div role="status" aria-label="正在载入设置…" aria-busy="true" className="flex min-h-0 flex-1 flex-col">
      <span className="sr-only">正在载入设置…</span>
      <SettingsBodySkeleton />
    </div>
  );
}

export function DocumentRoutePending() {
  return <RouteShellSkeleton variant="document" label="正在载入文档…" />;
}

function RouterLocation({ render }: { render: (location: { pathname: string; searchStr: string }) => ReactNode }) {
  const pathname = useLocation({ select: location => location.pathname });
  const searchStr = useLocation({ select: location => location.searchStr });
  return render({ pathname, searchStr });
}

function SafeRouteLocation({ render }: { render: (location: { pathname: string; searchStr: string }) => ReactNode }) {
  const router = useRouter({ warn: false });
  if (router) return <RouterLocation render={render} />;
  return render({
    pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
    searchStr: typeof window !== 'undefined' ? window.location.search : '',
  });
}

function resolveKnowledgePending(pathname: string) {
  if (pathname === '/all-docs') return <AllDocsRoutePending />;
  if (pathname.startsWith('/documents/')) return <DocumentRoutePending />;
  return <HomeRoutePending />;
}

export function KnowledgeRoutePending() {
  return <SafeRouteLocation render={({ pathname }) => resolveKnowledgePending(pathname)} />;
}

function resolveWorkspacePending(pathname: string, searchStr: string) {
  if (pathname.startsWith('/captures')) return <CapturesRoutePending />;
  if (pathname.startsWith('/agent')) return resolveAgentPending(searchStr);
  if (pathname.startsWith('/publishing')) return <BlogRoutePending />;
  if (pathname.startsWith('/settings')) return <SettingsRoutePending />;
  return resolveKnowledgePending(pathname);
}

export function WorkspaceRoutePending() {
  return <SafeRouteLocation render={({ pathname, searchStr }) => resolveWorkspacePending(pathname, searchStr)} />;
}

export function CapturesRoutePending() {
  return <RouteShellSkeleton variant="captures" label="正在载入收集箱…" />;
}

function resolveAgentPending(searchStr: string) {
  const hasConversation = Boolean(new URLSearchParams(searchStr).get('c'));
  return (
    <RouteShellSkeleton
      variant={hasConversation ? 'agent-conversation' : 'agent-hero'}
      label={hasConversation ? '正在载入对话…' : '正在载入 Agent…'}
    />
  );
}

export function AgentRoutePending() {
  return <SafeRouteLocation render={({ searchStr }) => resolveAgentPending(searchStr)} />;
}

export function BlogRoutePending() {
  return <RouteShellSkeleton variant="blog" label="正在载入博客…" />;
}

export function SettingsRoutePending() {
  return <RouteShellSkeleton variant="settings" label="正在载入设置…" />;
}

export function ToolRoutePending() {
  return (
    <main
      role="status"
      aria-label="正在载入扩展工具…"
      aria-busy="true"
      className="relative isolate grid min-h-dvh place-items-center bg-transparent px-4 py-8 text-kb-ink"
    >
      <AtmosphereBackdrop variant="quiet" fixed={false} />
      <span className="sr-only">正在载入扩展工具…</span>
      <div className="kb-glass-panel w-full max-w-md space-y-4 rounded-kb-hero-panel p-6">
        <Skeleton className="h-5 w-32 rounded-full" />
        <Skeleton className="h-24 w-full rounded-kb-tile bg-kb-well" />
        <div className="flex justify-end gap-2">
          <Skeleton className="h-9 w-20 rounded-full bg-kb-well" />
          <Skeleton className="h-9 w-24 rounded-full" />
        </div>
      </div>
    </main>
  );
}
