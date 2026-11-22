import { Skeleton } from '@dontskb/ui/kit/skeleton';

/** 设置页与 Agent 设置区通用的分组列表加载骨架屏。 */
export function SettingsListSkeleton({ label, rows = 2 }: { label: string; rows?: number }) {
  return (
    <div
      role="status"
      aria-label={label}
      aria-busy="true"
      className="divide-y divide-kb-line overflow-hidden rounded-kb-card border border-solid border-kb-line bg-kb-surface"
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center justify-between gap-3 px-4 py-3.5">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-3.5 w-32 rounded-full" />
            <Skeleton className="h-3 w-52 max-w-full rounded-full bg-kb-line/70" />
          </div>
          <Skeleton className="h-7 w-14 shrink-0 rounded-kb-control bg-kb-line/70" />
        </div>
      ))}
    </div>
  );
}
