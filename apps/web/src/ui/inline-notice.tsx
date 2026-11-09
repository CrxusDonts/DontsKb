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
        'flex flex-wrap items-start gap-3 rounded-lg border border-solid border-kb-line bg-kb-subtle px-3 py-2 text-sm leading-6',
        tone === 'error' && 'border-kb-danger bg-kb-danger-tint text-kb-danger',
        tone === 'success' && 'text-kb-success',
        className,
      )}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}
