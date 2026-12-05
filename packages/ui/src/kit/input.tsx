import type { ComponentProps } from 'react';
import { cn } from './cn';

export type InputProps = ComponentProps<'input'> & {
  variant?: 'default' | 'inline';
};

export function Input({ className, type, variant = 'default', ...props }: InputProps) {
  return (
    <input
      type={type}
      data-slot="input"
      data-variant={variant}
      className={cn(
        variant === 'inline'
          ? 'box-border h-9 w-full min-w-0 rounded-none border-0 bg-transparent px-0 py-1 text-right text-[15px] max-md:text-base text-kb-ink caret-kb-amber outline-none placeholder:text-kb-ink-3 selection:bg-kb-accent-soft selection:text-kb-ink aria-invalid:text-kb-danger disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50'
          : [
              'box-border h-9 w-full min-w-0 rounded-full border border-kb-field-border bg-kb-field-bg px-3.5 py-1 text-[13px] max-md:text-base text-kb-ink caret-kb-amber outline-none focus-visible:outline-hidden',
              'transition-[color,background-color,box-shadow,border-color] duration-(--kb-dur-fast) hover:border-kb-line-strong selection:bg-kb-accent-soft selection:text-kb-ink',
              'file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-[13px] file:font-medium file:text-kb-ink placeholder:text-kb-ink-3',
              'focus-visible:border-kb-amber focus-visible:bg-kb-glass-solid focus-visible:ring-[3px] focus-visible:ring-kb-ring aria-invalid:border-kb-danger',
              'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11',
            ],
        className,
      )}
      {...props}
    />
  );
}
