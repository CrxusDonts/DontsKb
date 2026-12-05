import type { ComponentProps } from 'react';
import { cn } from './cn';

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'box-border flex field-sizing-content min-h-20 w-full rounded-kb-tile border border-kb-field-border bg-kb-field-bg px-4 py-3 text-[13px] max-md:text-base leading-relaxed text-kb-ink caret-kb-amber outline-none focus-visible:outline-hidden',
        'transition-[color,background-color,box-shadow,border-color] duration-(--kb-dur-fast) hover:border-kb-line-strong placeholder:text-kb-ink-3 selection:bg-kb-accent-soft selection:text-kb-ink',
        'focus-visible:border-kb-amber focus-visible:bg-kb-glass-solid focus-visible:ring-[3px] focus-visible:ring-kb-ring aria-invalid:border-kb-danger',
        'disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11',
        className,
      )}
      {...props}
    />
  );
}
