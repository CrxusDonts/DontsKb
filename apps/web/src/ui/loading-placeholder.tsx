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
      className={`loading-placeholder${compact ? ' is-compact' : ''}${article ? ' is-article' : ''}`}
      role="status"
      aria-busy="true"
    >
      <span className={article ? 'loading-placeholder-caption' : 'sr-only'}>{label}</span>
      <div className="loading-placeholder-lines" aria-hidden="true">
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
