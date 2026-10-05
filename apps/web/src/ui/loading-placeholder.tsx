import './loading-placeholder.css';

/** Stable space while awaiting content; the accessible status is immediate. */
export function LoadingPlaceholder({
  label,
  compact = false,
  article = false,
}: {
  label: string;
  compact?: boolean;
  article?: boolean;
}) {
  return (
    <div
      className={`loading-placeholder relative py-4 ${compact ? 'is-compact min-h-24' : 'min-h-64'} ${article ? 'is-article min-h-[min(60vh,36rem)] pt-8' : ''}`}
      role="status"
      aria-busy="true"
    >
      <span className={article ? 'loading-placeholder-caption absolute top-0 left-0 text-xs text-subtle' : 'sr-only'}>
        {label}
      </span>
      <div
        className="loading-placeholder-lines grid gap-4 [&>span]:block [&>span]:h-3 [&>span]:w-[88%] [&>span]:rounded [&>span]:bg-hover [&>span:nth-child(even)]:w-[72%] [&>span:last-child]:w-[45%]"
        aria-hidden="true"
      >
        <span />
        <span />
        <span />
        {!compact && (
          <>
            <span />
            <span />
          </>
        )}
        {article && (
          <>
            <span />
            <span />
            <span />
            <span />
          </>
        )}
      </div>
    </div>
  );
}
