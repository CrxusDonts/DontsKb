import type { ReactNode } from 'react';
import { cn as twMerge } from '@dontskb/ui/kit/cn';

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
        'flex flex-wrap items-start gap-3 rounded-kb-card border border-solid border-kb-line bg-kb-sidebar px-3 py-2 text-[13px] leading-6 text-kb-fg',
        tone === 'error' && 'border-kb-danger/30 bg-kb-danger-tint text-kb-danger',
        tone === 'success' && 'border-kb-success/25 bg-kb-success-tint text-kb-success',
        className,
      )}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}
