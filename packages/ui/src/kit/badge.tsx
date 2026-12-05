import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './cn';

const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border border-transparent px-2.5 py-0.5 text-[12px] font-medium leading-tight [&>svg]:pointer-events-none [&>svg]:size-3',
  {
    variants: {
      tone: {
        neutral: 'bg-kb-well text-kb-ink-2',
        primary: 'bg-kb-accent-soft text-kb-accent-fg',
        accent: 'bg-kb-accent-soft text-kb-accent-fg',
        warning: 'bg-kb-warning-tint text-kb-accent-fg',
        danger: 'bg-kb-danger-tint text-kb-danger',
        success: 'bg-kb-success-tint text-kb-success',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
);

export function Badge({ className, tone, ...props }: ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ tone }), className)} {...props} />;
}
