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
    <div className="flex h-full min-h-0 flex-col px-2.5 pt-3 pb-2.5">
      <div className="mb-2.5 flex h-8 shrink-0 items-center justify-between px-1.5">
        <div className="flex items-center gap-2">
          <Skeleton className="size-[22px] rounded-[6px] bg-kb-accent/25" />
          <span className="font-kb-serif text-[16px] font-[650] tracking-[-0.015em] text-kb-fg">DontsKb</span>
        </div>
        <Skeleton className="size-6 rounded-md bg-kb-subtle" />
      </div>
      <Skeleton className="mb-3 h-8 w-full rounded-full bg-kb-surface shadow-kb-card" />
      <div className="grid shrink-0 gap-0.5">
        {[56, 68, 52].map((width, index) => (
          <div
            key={index}
            className={cn(
              'relative flex h-8 items-center gap-2 rounded-kb-menu-item px-2.5',
              active === index && 'bg-kb-subtle',
            )}
          >
            <Skeleton className="size-4 shrink-0 rounded bg-kb-fg/12" />
            <Skeleton className="h-3 rounded-full bg-kb-fg/12" style={{ width }} />
          </div>
        ))}
      </div>
      {hasContext && (
        <>
          <div className="mx-1.5 my-2.5 h-px shrink-0 bg-kb-line/55" />
          <div className="space-y-1.5 px-1.5 pt-1">
            {[86, 72, 92, 64, 78].map((percent, index) => (
              <div key={index} className={cn('flex h-7 items-center', index === 1 || index === 4 ? 'pl-4' : 'pl-1')}>
                <Skeleton className="h-3 rounded-full bg-kb-subtle" style={{ width: `${percent}%` }} />
              </div>
            ))}
          </div>
        </>
      )}
      <div className="mt-auto grid shrink-0 gap-1 pt-2">
        <div className="grid gap-0.5">
          <div className="flex h-8 items-center gap-2 px-2.5">
            <Skeleton className="size-3.5 rounded bg-kb-subtle" />
            <Skeleton className="h-3 w-14 rounded-full bg-kb-subtle" />
          </div>
          <div className="flex h-8 items-center gap-2 px-2.5">
            <Skeleton className="size-3.5 rounded bg-kb-subtle" />
            <Skeleton className="h-3 w-10 rounded-full bg-kb-subtle" />
          </div>
        </div>
        <div className="flex h-8 items-center gap-2 px-2 pt-0.5">
          <Skeleton className="size-[22px] rounded-full bg-kb-accent/25" />
          <Skeleton className="h-3 w-20 rounded-full bg-kb-subtle" />
        </div>
      </div>
    </div>
  );
}

function HomeBodySkeleton() {
  return (
    <div className="mx-auto box-border w-full max-w-[720px] px-6 pt-12 pb-10">
      <Skeleton className="h-8 w-28 rounded-lg" />
      <Skeleton className="mt-3 mb-6 h-3.5 w-36 rounded-full bg-kb-subtle" />
      <div className="flex gap-2">
        <Skeleton className="h-9 w-28 rounded-kb-control" />
        <Skeleton className="h-9 w-32 rounded-kb-control bg-kb-subtle" />
      </div>
      <div className="mt-10 space-y-2.5">
        <Skeleton className="mb-4 h-5 w-16 rounded-md" />
        {[0, 1, 2, 3].map(row => (
          <div
            key={row}
            className="flex min-h-14 items-center gap-3 rounded-kb-card bg-kb-surface px-4 py-3 shadow-kb-card"
          >
            <Skeleton className="size-[18px] shrink-0 rounded bg-kb-subtle" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className={cn('h-3.5 rounded-full', row % 2 === 0 ? 'w-3/5' : 'w-2/5')} />
              <Skeleton className="h-2.5 w-1/4 rounded-full bg-kb-subtle" />
            </div>
            <Skeleton className="h-3 w-12 shrink-0 rounded-full bg-kb-subtle" />
          </div>
        ))}
      </div>
    </div>
  );
}

function DocumentBodySkeleton() {
  return (
    <div className="mx-auto box-border w-full max-w-[680px] px-5 pt-9 pb-16 md:px-10">
      <Skeleton className="mb-8 h-9 w-3/5 rounded-lg" />
      <div className="space-y-4">
        <Skeleton className="h-3.5 w-11/12 rounded-full" />
        <Skeleton className="h-3.5 w-4/5 rounded-full" />
        <Skeleton className="h-3.5 w-3/4 rounded-full bg-kb-subtle" />
      </div>
      <Skeleton className="mt-10 mb-4 h-5 w-1/3 rounded-md" />
      <div className="space-y-4">
        <Skeleton className="h-3.5 w-full rounded-full" />
        <Skeleton className="h-3.5 w-5/6 rounded-full" />
        <Skeleton className="h-3.5 w-2/3 rounded-full bg-kb-subtle" />
      </div>
      <Skeleton className="mt-10 mb-4 h-5 w-2/5 rounded-md" />
      <div className="space-y-4">
        <Skeleton className="h-3.5 w-10/12 rounded-full" />
        <Skeleton className="h-3.5 w-1/2 rounded-full bg-kb-subtle" />
      </div>
    </div>
  );
}

export function CaptureCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="flex flex-col gap-2.5">
      <Skeleton className="mt-1 h-3 w-12 rounded-full bg-kb-subtle" />
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className="flex items-start gap-3 rounded-kb-card border border-solid border-kb-line bg-kb-surface p-3.5"
        >
          <div className="min-w-0 flex-1 space-y-2.5">
            <Skeleton className={cn('h-4 rounded-md', index % 2 === 0 ? 'w-3/5' : 'w-2/5')} />
            <Skeleton className="h-3 w-11/12 rounded-full bg-kb-subtle" />
            <Skeleton className="h-3 w-4/6 rounded-full bg-kb-subtle" />
            <div className="flex items-center gap-2 pt-1">
              <Skeleton className="h-4 w-14 rounded-full bg-kb-subtle" />
              <Skeleton className="h-3 w-12 rounded-full bg-kb-subtle" />
            </div>
          </div>
          {index % 2 === 0 && <Skeleton className="size-[84px] shrink-0 rounded-lg bg-kb-subtle" />}
        </div>
      ))}
    </div>
  );
}

function CapturesBodySkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-3 border-b border-kb-line px-[18px] py-3">
        <Skeleton className="h-11 w-full rounded-kb-card bg-kb-subtle" />
        <div className="flex items-center justify-end">
          <Skeleton className="h-9 w-full max-w-[280px] rounded-kb-control bg-kb-subtle" />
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
      <Skeleton className="mb-3.5 size-10 rounded-2xl" />
      <Skeleton className="h-8 w-52 rounded-lg" />
      <Skeleton className="mt-2.5 h-3.5 w-72 max-w-full rounded-full bg-kb-subtle" />
      <Skeleton className="mt-6 h-[116px] w-full rounded-[20px] border border-kb-line bg-kb-subtle/80" />
      <div className="mt-4 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-3">
        {[0, 1, 2].map(card => (
          <div key={card} className="rounded-kb-card border border-kb-line bg-kb-surface p-3.5">
            <Skeleton className="mb-2.5 size-7 rounded-lg" />
            <Skeleton className="h-3.5 w-20 rounded-full" />
            <Skeleton className="mt-2 h-2.5 w-full rounded-full bg-kb-subtle" />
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
          <Skeleton className="h-10 w-full rounded-2xl bg-kb-subtle" />
        </div>
        <div className="space-y-3 pt-2">
          <Skeleton className="h-3 w-24 rounded-full bg-kb-subtle" />
          <Skeleton className="h-3.5 w-11/12 rounded-full" />
          <Skeleton className="h-3.5 w-5/6 rounded-full" />
          <Skeleton className="h-3.5 w-3/5 rounded-full bg-kb-subtle" />
        </div>
      </div>
      <Skeleton className="mt-auto h-[104px] w-full shrink-0 rounded-[20px] border border-kb-line bg-kb-subtle/80" />
    </div>
  );
}

function BlogBodySkeleton() {
  return (
    <div className="mx-auto w-full max-w-[760px] px-8 py-6 max-sm:px-4">
      <div className="mb-6 flex gap-2 border-b border-kb-line pb-3">
        <Skeleton className="h-8 w-20 rounded-kb-control" />
        <Skeleton className="h-8 w-20 rounded-kb-control bg-kb-subtle" />
        <Skeleton className="h-8 w-16 rounded-kb-control bg-kb-subtle" />
      </div>
      <div className="space-y-4">
        {[0, 1, 2].map(card => (
          <div key={card} className="rounded-kb-card border border-kb-line p-4 space-y-3">
            <Skeleton className="h-4 w-32 rounded-md" />
            <Skeleton className="h-9 w-full rounded-kb-control bg-kb-subtle" />
            <Skeleton className="h-3 w-2/3 rounded-full bg-kb-subtle" />
          </div>
        ))}
      </div>
    </div>
  );
}

function SettingsBodySkeleton() {
  return (
    <div className="flex min-h-0 flex-1 max-[840px]:flex-col">
      <div className="w-[190px] shrink-0 space-y-1.5 border-r border-kb-line p-3 max-[840px]:flex max-[840px]:w-full max-[840px]:gap-2 max-[840px]:space-y-0 max-[840px]:overflow-hidden max-[840px]:border-r-0 max-[840px]:border-b">
        {[72, 88, 64, 96, 80, 72].map((width, index) => (
          <div
            key={index}
            className={cn('flex h-8 shrink-0 items-center rounded-[9px] px-2.5', index === 0 && 'bg-kb-subtle')}
          >
            <Skeleton className="h-3 rounded-full" style={{ width }} />
          </div>
        ))}
      </div>
      <div className="min-w-0 flex-1 px-8 py-5.5 max-[840px]:px-5">
        <div className="max-w-[640px] space-y-6">
          <div className="space-y-2">
            <Skeleton className="h-6 w-28 rounded-md" />
            <Skeleton className="h-3.5 w-64 rounded-full bg-kb-subtle" />
          </div>
          {[0, 1].map(group => (
            <div key={group} className="rounded-kb-card border border-kb-line divide-y divide-kb-line">
              {[0, 1].map(row => (
                <div key={row} className="flex items-center justify-between gap-4 px-4 py-3.5">
                  <div className="w-2/3 space-y-2">
                    <Skeleton className="h-3.5 w-1/2 rounded-full" />
                    <Skeleton className="h-2.5 w-4/5 rounded-full bg-kb-subtle" />
                  </div>
                  <Skeleton className="h-7 w-14 shrink-0 rounded-full bg-kb-subtle" />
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
    <div className="mx-auto box-border w-full max-w-[1040px] px-6 pt-10 pb-12">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Skeleton className="h-8 w-28 rounded-lg" />
          <Skeleton className="mt-2.5 h-3.5 w-24 rounded-full bg-kb-subtle" />
        </div>
        <Skeleton className="h-9 w-24 rounded-kb-control" />
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-2.5">
        <Skeleton className="h-9 min-w-[200px] flex-1 rounded-kb-control bg-kb-subtle" />
        <Skeleton className="h-8 w-36 rounded-kb-control bg-kb-subtle" />
        <Skeleton className="h-8 w-16 rounded-kb-control bg-kb-subtle" />
      </div>
      <div className="mt-6 grid gap-2">
        {[0, 1, 2, 3].map(row => (
          <div key={row} className="flex h-14 items-center gap-3 rounded-kb-card bg-kb-surface px-4 shadow-kb-card">
            <Skeleton className="size-4 shrink-0 rounded bg-kb-subtle" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className={cn('h-3.5 rounded-full', row % 2 === 0 ? 'w-2/5' : 'w-1/3')} />
              <Skeleton className="h-2.5 w-1/4 rounded-full bg-kb-subtle" />
            </div>
            <Skeleton className="h-3 w-14 shrink-0 rounded-full bg-kb-subtle" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** 路由懒加载过渡外壳：严格复刻 AppShell 尺寸与轻透暖纸视觉，避免切页时侧栏/画布闪空跳变。 */
export function RouteShellSkeleton({
  variant,
  label = '正在切换页面…',
}: {
  variant: RouteSkeletonVariant;
  label?: string;
}) {
  const { sidebarCollapsed } = readInitialShellLayout();
  const hideHeaderBorder = variant === 'agent-hero' || variant === 'home' || variant === 'document';
  const hideDesktopTopBar = variant === 'settings' || variant === 'blog';
  return (
    <div
      role="status"
      aria-label={label}
      aria-busy="true"
      className="bg-kb-paper flex h-dvh box-border overflow-hidden font-kb-ui text-[13px] text-kb-fg"
    >
      <span className="sr-only">{label}</span>
      {!sidebarCollapsed && (
        <div className="hidden w-[244px] shrink-0 overflow-hidden bg-kb-sidebar md:block">
          <SidebarSkeleton variant={variant} />
        </div>
      )}
      <div className="workspace-main bg-kb-paper flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden max-md:pb-[calc(58px+env(safe-area-inset-bottom))]">
        <div
          data-route-skeleton-topbar
          className={cn(
            'flex h-[46px] shrink-0 items-center justify-between border-b px-5',
            hideHeaderBorder ? 'border-transparent' : 'border-kb-line/55',
            hideDesktopTopBar && 'md:hidden',
          )}
        >
          <Skeleton className="h-4 w-28 rounded-full bg-kb-subtle" />
          <div className="flex items-center gap-2">
            <Skeleton className="size-7 rounded-md bg-kb-subtle" />
            <Skeleton className="size-7 rounded-md bg-kb-subtle" />
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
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
      <div className="fixed inset-x-0 bottom-0 z-20 box-border flex h-[calc(58px+env(safe-area-inset-bottom))] items-center justify-around border-t border-kb-line bg-kb-sidebar px-2 pb-[env(safe-area-inset-bottom)] md:hidden">
        {[0, 1, 2, 3].map(item => (
          <div key={item} className="flex flex-col items-center gap-1">
            <Skeleton className="size-5 rounded-md bg-kb-subtle" />
            <Skeleton className="h-2.5 w-8 rounded-full bg-kb-subtle" />
          </div>
        ))}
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
    <div className="mx-auto w-full max-w-[680px] px-5 pt-9 md:px-10">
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
      className="grid min-h-dvh place-items-center bg-kb-paper px-4 py-8 text-kb-fg"
    >
      <span className="sr-only">正在载入扩展工具…</span>
      <div className="w-full max-w-md space-y-4 rounded-kb-dialog border border-kb-line bg-kb-surface p-6">
        <Skeleton className="h-5 w-32 rounded-md" />
        <Skeleton className="h-24 w-full rounded-kb-card bg-kb-subtle" />
        <div className="flex justify-end gap-2">
          <Skeleton className="h-9 w-20 rounded-kb-control bg-kb-subtle" />
          <Skeleton className="h-9 w-24 rounded-kb-control" />
        </div>
      </div>
    </main>
  );
}
