import type { ReactNode } from 'react';
import { twMerge } from 'tailwind-merge';

export function InlineNotice({
  tone = 'info',
  children,
  action,
  className,
}: {
  tone?: 'info' | 'error' | 'success';
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={twMerge(
        'flex flex-wrap items-start gap-3 rounded-lg border border-solid border-subtle bg-panel px-3 py-2 text-sm leading-6',
        tone === 'error' && 'border-[var(--status-danger-border)] bg-[var(--status-danger-surface)] text-danger',
        tone === 'success' && 'text-success',
        className,
      )}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}
