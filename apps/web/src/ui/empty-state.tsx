import type { ReactNode } from 'react';

export function EmptyState({ icon, children, action }: { icon: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty-state flex flex-col items-center gap-3 px-2 py-6 text-center text-sm leading-7 text-kb-fg-muted">
      <span className="inline-flex text-kb-fg-faint" aria-hidden="true">
        {icon}
      </span>
      <p className="m-0">{children}</p>
      {action}
    </div>
  );
}
