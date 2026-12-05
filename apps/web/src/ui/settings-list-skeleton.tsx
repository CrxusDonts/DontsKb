import { Skeleton } from '@dontskb/ui/kit/skeleton';

/** 设置页与 Agent 设置区通用的分组列表加载骨架屏。 */
export function SettingsListSkeleton({ label, rows = 2 }: { label: string; rows?: number }) {
  return (
    <div
      role="status"
      aria-label={label}
      aria-busy="true"
      className="kb-glass-panel divide-y-[0.5px] divide-kb-hairline overflow-hidden rounded-kb-panel"
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex min-h-[60px] items-center justify-between gap-3 px-[18px] py-3.5">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-3.5 w-32 rounded-full" />
            <Skeleton className="h-3 w-52 max-w-full rounded-full bg-kb-well/75" />
          </div>
          <Skeleton className="h-7 w-14 shrink-0 rounded-full bg-kb-well/75" />
        </div>
      ))}
    </div>
  );
}
