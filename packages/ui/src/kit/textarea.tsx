import type { ComponentProps } from 'react';
import { cn } from './cn';

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'box-border flex field-sizing-content min-h-16 w-full rounded-kb-control border border-kb-control bg-kb-paper px-3 py-2 text-[13px] leading-relaxed text-kb-fg outline-none focus-visible:outline-hidden',
        'transition-[color,background-color,box-shadow,border-color] duration-(--kb-dur-fast) hover:border-kb-line-strong placeholder:text-kb-fg-muted selection:bg-kb-primary selection:text-kb-on-primary',
        'focus-visible:border-kb-primary focus-visible:bg-kb-surface focus-visible:ring-[3px] focus-visible:ring-kb-ring aria-invalid:border-kb-danger',
        'disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11',
        className,
      )}
      {...props}
    />
  );
}
