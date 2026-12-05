import { cn as twMerge } from '@dontskb/ui/kit/cn';
import type { ReactNode } from 'react';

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
        'flex flex-wrap items-start gap-3 rounded-kb-tile px-4 py-3 text-[13px] leading-6 text-kb-ink',
        tone === 'info' && 'kb-glass-panel',
        tone === 'error' && 'border-[0.5px] border-solid border-kb-danger/30 bg-kb-danger-tint text-kb-danger',
        tone === 'success' && 'border-[0.5px] border-solid border-kb-success/30 bg-kb-success-tint text-kb-success',
        className,
      )}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}
