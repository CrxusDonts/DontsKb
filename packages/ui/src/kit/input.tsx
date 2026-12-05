import type { ComponentProps } from 'react';
import { cn } from './cn';

export function Input({ className, type, ...props }: ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'box-border h-[34px] w-full min-w-0 rounded-kb-control border border-kb-line/85 bg-kb-surface px-3 py-1 text-[13px] max-md:text-base text-kb-fg shadow-[0_1px_2px_rgb(24_22_18/0.025)] outline-none focus-visible:outline-hidden',
        'transition-[color,background-color,box-shadow,border-color] duration-(--kb-dur-fast) hover:border-kb-line-strong selection:bg-kb-accent-soft selection:text-kb-fg',
        'file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-[13px] file:font-medium file:text-kb-fg placeholder:text-kb-fg-faint',
        'focus-visible:border-kb-control focus-visible:bg-kb-surface focus-visible:ring-[3px] focus-visible:ring-kb-ring aria-invalid:border-kb-danger',
        'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11',
        className,
      )}
      {...props}
    />
  );
}
