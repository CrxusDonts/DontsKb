/** BeUI tooltip surface; hover delay/truncation and placement belong to the caller. */
import type { ComponentProps } from 'react';
import { twMerge } from 'tailwind-merge';

export function TooltipSurface({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      {...props}
      role="tooltip"
      className={twMerge(
        'z-[100] max-w-[min(22rem,calc(100vw-1rem))] max-h-[calc(100dvh-1rem)] overflow-auto rounded-lg border border-solid border-subtle bg-raised px-3 py-2 text-xs leading-6 text-foreground shadow-[var(--shadow-float)]',
        className,
      )}
    />
  );
}
