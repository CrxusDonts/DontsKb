/** Stable space while awaiting content; the accessible status is immediate. */
export function LoadingPlaceholder({
  label,
  compact = false,
  article = false,
  list = false,
}: {
  label: string;
  compact?: boolean;
  article?: boolean;
  list?: boolean;
}) {
  const reveal =
    'animate-[kb-overlay-in_var(--kb-dur-overlay)_var(--kb-ease-out)_180ms_both] transform-none! motion-reduce:animate-none';
  return (
    <div
      className={`loading-placeholder relative py-4 ${compact ? 'is-compact min-h-24' : 'min-h-64'} ${list ? 'is-list' : ''} ${article ? 'is-article min-h-[min(60vh,36rem)] pt-8' : ''}`}
      role="status"
      aria-busy="true"
    >
      <span
        className={
          article
            ? `loading-placeholder-caption absolute top-0 left-0 text-xs text-kb-fg-faint ${reveal} [animation-delay:300ms]`
            : 'sr-only'
        }
      >
        {label}
      </span>
      <div
        className={`loading-placeholder-lines grid ${article ? 'gap-5' : list ? `gap-6 ${reveal}` : `gap-4 ${reveal}`}`}
        aria-hidden="true"
      >
        {article && <span className="loading-placeholder-title mb-6 block h-8 w-[58%] rounded bg-kb-tint" />}
        {Array.from({ length: compact ? 3 : article ? 9 : 5 }, (_, index) => (
          <span
            key={index}
            className={`block rounded bg-kb-tint ${list ? 'h-10 w-full' : article && (index === 2 || index === 5) ? 'mt-8 h-5 w-[36%]' : `h-3 ${index === (compact ? 2 : article ? 8 : 4) ? 'w-[45%]' : index % 2 === 0 ? 'w-[88%]' : 'w-[72%]'}`}`}
          />
        ))}
      </div>
    </div>
  );
}
