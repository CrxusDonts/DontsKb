import { Skeleton } from '@dontskb/ui/kit/skeleton';

/** 消息流内部骨架：用于切换已有历史会话或等待 snapshot 时保持对话区稳定高度。 */
export function AgentMessagesSkeleton({ label = '正在读取对话…' }: { label?: string }) {
  return (
    <div role="status" aria-label="正在读取对话" aria-busy="true" className="space-y-6 py-2">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="ml-auto w-3/5 max-w-[360px]">
        <Skeleton className="h-10 w-full rounded-kb-tile bg-kb-well" />
      </div>
      <div aria-hidden="true" className="space-y-3 pt-2">
        <Skeleton className="h-3 w-24 rounded-full bg-kb-well" />
        <Skeleton className="h-3.5 w-11/12 rounded-full bg-kb-well/75" />
        <Skeleton className="h-3.5 w-5/6 rounded-full bg-kb-well/75" />
        <Skeleton className="h-3.5 w-3/5 rounded-full bg-kb-well" />
      </div>
      <div aria-hidden="true" className="ml-auto w-2/5 max-w-[260px] pt-2">
        <Skeleton className="h-9 w-full rounded-kb-tile bg-kb-well" />
      </div>
      <div aria-hidden="true" className="space-y-3 pt-1">
        <Skeleton className="h-3 w-20 rounded-full bg-kb-well" />
        <Skeleton className="h-3.5 w-10/12 rounded-full bg-kb-well/75" />
        <Skeleton className="h-3.5 w-2/3 rounded-full bg-kb-well" />
      </div>
    </div>
  );
}

/** Keeps the conversation footprint while its code or initial content is loading. */
export function AgentRouteLoading({ draft = false }: { draft?: boolean }) {
  return (
    <div
      role="status"
      aria-label="正在载入对话"
      aria-busy="true"
      className="mx-auto flex min-h-0 w-full max-w-[740px] flex-1 flex-col px-4 py-5"
    >
      <span className="sr-only">正在载入对话</span>
      {draft ? (
        <div aria-hidden className="m-auto grid justify-items-center gap-4">
          <Skeleton className="h-7 w-28 rounded-full bg-kb-well" />
          <div className="flex gap-2">
            <Skeleton className="h-8 w-24 rounded-full bg-kb-well" />
            <Skeleton className="h-8 w-24 rounded-full bg-kb-well" />
          </div>
        </div>
      ) : (
        <AgentMessagesSkeleton />
      )}
      <Skeleton className="kb-glass-panel mt-auto h-28 w-full shrink-0 rounded-kb-hero-panel" />
    </div>
  );
}
