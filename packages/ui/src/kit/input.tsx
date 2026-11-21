import type { ComponentProps } from 'react';
import { cn } from './cn';

export function Input({ className, type, ...props }: ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'box-border h-[34px] w-full min-w-0 rounded-kb-control border border-kb-control bg-kb-subtle/60 px-3 py-1 text-[13px] text-kb-fg outline-none focus-visible:outline-hidden',
        'transition-[color,background-color,box-shadow,border-color] duration-(--kb-dur-fast) hover:border-kb-fg-faint/60 selection:bg-kb-primary selection:text-kb-on-primary',
        'file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-[13px] file:font-medium file:text-kb-fg placeholder:text-kb-fg-muted',
        'focus-visible:border-kb-primary focus-visible:bg-kb-surface focus-visible:ring-[3px] focus-visible:ring-kb-ring aria-invalid:border-kb-danger',
        'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11',
        className,
      )}
      {...props}
    />
  );
}
