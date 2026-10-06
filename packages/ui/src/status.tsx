import type { ReactNode } from 'react';
import { twMerge } from 'tailwind-merge';

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'success' | 'warning' | 'error';
  className?: string;
}) {
  return (
    <span
      className={twMerge(
        'inline-flex items-center gap-1 rounded-md bg-panel px-2 py-1 text-xs leading-4 text-muted',
        tone === 'success' && 'bg-selected text-success',
        tone === 'warning' && 'text-warning',
        tone === 'error' && 'text-danger',
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Status(props: ComponentPropsForStatus) {
  return (
    <span role="status">
      <Badge {...props} />
    </span>
  );
}
type ComponentPropsForStatus = Parameters<typeof Badge>[0];
