import { Skeleton } from '@dontskb/ui/kit/skeleton';

/** 消息流内部骨架：用于切换已有历史会话或等待 snapshot 时保持对话区稳定高度。 */
export function AgentMessagesSkeleton({ label = '正在读取对话…' }: { label?: string }) {
  return (
    <div role="status" aria-label="正在读取对话" aria-busy="true" className="space-y-6 py-2">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="ml-auto w-3/5 max-w-[360px]">
        <Skeleton className="h-10 w-full rounded-kb-surface bg-kb-subtle" />
      </div>
      <div aria-hidden="true" className="space-y-3 pt-2">
        <Skeleton className="h-3 w-24 rounded-full bg-kb-subtle" />
        <Skeleton className="h-3.5 w-11/12 rounded-full" />
        <Skeleton className="h-3.5 w-5/6 rounded-full" />
        <Skeleton className="h-3.5 w-3/5 rounded-full bg-kb-subtle" />
      </div>
      <div aria-hidden="true" className="ml-auto w-2/5 max-w-[260px] pt-2">
        <Skeleton className="h-9 w-full rounded-kb-surface bg-kb-subtle" />
      </div>
      <div aria-hidden="true" className="space-y-3 pt-1">
        <Skeleton className="h-3 w-20 rounded-full bg-kb-subtle" />
        <Skeleton className="h-3.5 w-10/12 rounded-full" />
        <Skeleton className="h-3.5 w-2/3 rounded-full bg-kb-subtle" />
      </div>
    </div>
  );
}

/** Keeps the conversation footprint while its code or initial content is loading. */
export function AgentRouteLoading({ mode = 'conversation' }: { mode?: 'hero' | 'conversation' }) {
  if (mode === 'hero') {
    return (
      <div
        role="status"
        aria-label="正在载入对话"
        aria-busy="true"
        className="mx-auto my-auto flex w-full max-w-[700px] flex-col items-center px-4 pb-8 pt-4 sm:px-6 sm:pb-[8vh]"
      >
        <span className="sr-only">正在载入对话</span>
        <Skeleton className="mb-3.5 size-9 rounded-kb-surface" />
        <Skeleton className="h-8 w-52 rounded-kb-control" />
        <Skeleton className="mt-2.5 h-3.5 w-72 max-w-full rounded-full bg-kb-subtle" />
        <Skeleton className="mt-6 h-[116px] w-full rounded-kb-dialog border border-kb-line bg-kb-surface" />
        <div aria-hidden="true" className="mt-4 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-3">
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
  return (
    <div
      role="status"
      aria-label="正在载入对话"
      aria-busy="true"
      className="mx-auto flex min-h-0 w-full max-w-[740px] flex-1 flex-col px-4 py-5"
    >
      <span className="sr-only">正在载入对话</span>
      <div aria-hidden="true" className="space-y-6">
        <div className="ml-auto w-3/5 max-w-[360px]">
          <Skeleton className="h-10 w-full rounded-kb-surface bg-kb-subtle" />
        </div>
        <div className="space-y-3 pt-2">
          <Skeleton className="h-3 w-24 rounded-full bg-kb-subtle" />
          <Skeleton className="h-3.5 w-5/6 rounded-full" />
          <Skeleton className="h-3.5 w-4/6 rounded-full bg-kb-subtle" />
        </div>
      </div>
      <Skeleton className="mt-auto h-28 w-full shrink-0 rounded-kb-dialog border border-kb-line bg-kb-surface" />
    </div>
  );
}
