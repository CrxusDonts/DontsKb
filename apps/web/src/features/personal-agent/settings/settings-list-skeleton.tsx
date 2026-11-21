import { Skeleton } from '@dontskb/ui/kit/skeleton';

export function SettingsListSkeleton({ label, rows = 2 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-label={label} aria-busy="true" className="space-y-3 px-3.5 py-3">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} aria-hidden="true" className="flex min-h-10 items-center justify-between gap-4">
          <div className="w-2/3 space-y-2">
            <Skeleton className="h-3 w-3/4 rounded-full" />
            <Skeleton className="h-2.5 w-1/2 rounded-full bg-kb-subtle" />
          </div>
          <Skeleton className="h-7 w-12 shrink-0 rounded-full bg-kb-subtle" />
        </div>
      ))}
    </div>
  );
}
