export function SettingsListSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} aria-busy="true" className="space-y-3 px-3.5 py-3">
      <span className="sr-only">{label}</span>
      {[0, 1].map(row => (
        <div key={row} aria-hidden="true" className="flex min-h-10 items-center justify-between gap-4">
          <div className="w-2/3 space-y-2 motion-safe:animate-pulse">
            <div className="h-3 w-3/4 rounded-full bg-kb-control" />
            <div className="h-2.5 w-1/2 rounded-full bg-kb-subtle" />
          </div>
          <div className="h-7 w-12 rounded-full bg-kb-subtle motion-safe:animate-pulse" />
        </div>
      ))}
    </div>
  );
}
