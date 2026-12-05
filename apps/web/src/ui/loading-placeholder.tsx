import { Skeleton } from '@dontskb/ui/kit/skeleton';

/** Stable space while awaiting content; the accessible status is immediate. */
export function LoadingPlaceholder({
  label,
  compact = false,
  article = false,
  hideTitle = false,
  list = false,
}: {
  label: string;
  compact?: boolean;
  article?: boolean;
  hideTitle?: boolean;
  list?: boolean;
}) {
  return (
    <div
      className={`loading-placeholder relative ${article && hideTitle ? 'pt-1 pb-4' : 'py-4'} ${compact ? 'is-compact min-h-24' : 'min-h-64'} ${list ? 'is-list' : ''} ${article ? (hideTitle ? 'is-article min-h-[min(60vh,36rem)]' : 'is-article min-h-[min(60vh,36rem)] pt-8') : ''}`}
      role="status"
      aria-busy="true"
    >
      <span
        className={
          article
            ? hideTitle
              ? 'loading-placeholder-caption mb-4 block text-xs text-kb-ink-3 kb-content-enter'
              : 'loading-placeholder-caption absolute top-0 left-0 text-xs text-kb-ink-3 kb-content-enter'
            : 'sr-only'
        }
      >
        {label}
      </span>
      <div
        className={`loading-placeholder-lines grid ${article ? 'gap-4.5' : list ? 'gap-3.5' : 'gap-3.5'}`}
        aria-hidden="true"
      >
        {article && !hideTitle && <Skeleton className="loading-placeholder-title mb-5 h-8 w-[58%] rounded-kb-ribbon" />}
        {Array.from({ length: compact ? 3 : article ? 9 : 5 }, (_, index) => (
          <Skeleton
            key={index}
            className={
              list
                ? 'h-12 w-full rounded-kb-tile bg-kb-well'
                : article && (index === 2 || index === 5)
                  ? 'mt-7 h-5 w-[36%] rounded-kb-ribbon'
                  : `h-3.5 rounded-full ${index === (compact ? 2 : article ? 8 : 4) ? 'w-[45%] bg-kb-well/80' : index % 2 === 0 ? 'w-[88%]' : 'w-[72%]'}`
            }
          />
        ))}
      </div>
    </div>
  );
}
