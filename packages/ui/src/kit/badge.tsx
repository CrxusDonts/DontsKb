import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './cn';

const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-kb-menu-item border px-2 py-0.5 text-[11.5px] font-medium [&>svg]:pointer-events-none [&>svg]:size-3',
  {
    variants: {
      tone: {
        neutral: 'border-transparent bg-kb-subtle text-kb-fg-muted',
        primary: 'border-transparent bg-kb-tint text-kb-tint-fg',
        accent: 'border-transparent bg-kb-accent-soft text-kb-accent-fg',
        warning: 'border-transparent bg-kb-warning-tint text-kb-warning',
        danger: 'border-transparent bg-kb-danger-tint text-kb-danger',
        success: 'border-transparent bg-kb-success-tint text-kb-success',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
);

export function Badge({ className, tone, ...props }: ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ tone }), className)} {...props} />;
}
