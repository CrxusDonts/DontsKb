import './loading-placeholder.css';

/** Stable space while awaiting content; the accessible status is immediate. */
export function LoadingPlaceholder({ label, compact = false }: { label: string; compact?: boolean }) {
  return <div className={`loading-placeholder${compact ? ' is-compact' : ''}`} role="status" aria-busy="true">
    <span className="sr-only">{label}</span>
    <div className="loading-placeholder-lines" aria-hidden="true">
      <span /><span /><span />{!compact && <><span /><span /></>}
    </div>
  </div>;
}
