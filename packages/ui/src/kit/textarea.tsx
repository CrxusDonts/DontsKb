import type { ComponentProps } from 'react';
import { cn } from './cn';

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'box-border flex field-sizing-content min-h-16 w-full rounded-kb-control border border-kb-line/85 bg-kb-surface px-3 py-2 text-[13px] max-md:text-base leading-relaxed text-kb-fg shadow-[0_1px_2px_rgb(24_22_18/0.025)] outline-none focus-visible:outline-hidden',
        'transition-[color,background-color,box-shadow,border-color] duration-(--kb-dur-fast) hover:border-kb-line-strong placeholder:text-kb-fg-faint selection:bg-kb-accent-soft selection:text-kb-fg',
        'focus-visible:border-kb-control focus-visible:bg-kb-surface focus-visible:ring-[3px] focus-visible:ring-kb-ring aria-invalid:border-kb-danger',
        'disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11',
        className,
      )}
      {...props}
    />
  );
}
