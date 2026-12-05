import { Badge as KitBadge } from '@dontskb/ui/kit/badge';
import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type * as React from 'react';

import { cn } from './utils';

const badgeVariants = cva(
  'rounded-full transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring',
  {
    variants: {
      variant: {
        neutral: 'border-transparent bg-kb-well text-kb-ink-2 [a&]:hover:bg-kb-hover',
        primary: 'border-transparent bg-kb-accent-soft text-kb-accent-fg [a&]:hover:bg-kb-accent-soft/80',
        success: 'border-transparent bg-kb-success-tint text-kb-success [a&]:hover:bg-kb-success-tint/80',
        warning: 'border-transparent bg-kb-warning-tint text-kb-warning [a&]:hover:bg-kb-warning-tint/80',
        destructive: 'border-transparent bg-kb-danger-tint text-kb-danger [a&]:hover:bg-kb-danger-tint/80',
        outline: 'border-kb-hairline bg-transparent text-kb-ink [a&]:hover:bg-kb-well',
        solid: 'border-transparent bg-kb-ink text-kb-on-primary [a&]:hover:bg-kb-ink/90',
        signal: 'border-transparent bg-kb-amber text-kb-on-solid [a&]:hover:bg-kb-amber/90',
      },
      size: {
        sm: 'h-5 px-2 text-[0.6875rem]',
        md: 'h-6 px-2.5 text-xs',
      },
      mono: {
        true: 'font-mono kb-tabular',
      },
    },
    defaultVariants: { variant: 'neutral', size: 'md' },
  },
);

const kitToneMap = {
  neutral: 'neutral',
  primary: 'primary',
  success: 'success',
  warning: 'warning',
  destructive: 'danger',
  outline: 'neutral',
  solid: 'neutral',
  signal: 'accent',
} as const;

type BadgeProps = React.ComponentProps<'span'> &
  VariantProps<typeof badgeVariants> & {
    asChild?: boolean;
    /** A leading status dot in the badge color; `"pulse"` adds a live-signal ping. */
    dot?: boolean | 'pulse';
  };

function Badge({
  className,
  variant = 'neutral',
  size = 'md',
  mono,
  asChild = false,
  dot = false,
  children,
  ...props
}: BadgeProps) {
  const resolvedVariant = variant ?? 'neutral';
  const dotNode = dot ? (
    <span data-slot="badge-dot" aria-hidden="true" className="relative inline-flex size-1.5 shrink-0">
      {dot === 'pulse' && (
        <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-60 motion-reduce:hidden" />
      )}
      <span className="relative size-1.5 rounded-full bg-current" />
    </span>
  ) : null;

  if (asChild) {
    return (
      <Slot.Root
        data-slot="badge"
        data-variant={resolvedVariant}
        className={cn(
          'inline-flex w-fit shrink-0 items-center justify-center gap-1.5 whitespace-nowrap border font-medium [&>svg]:pointer-events-none [&>svg]:size-3',
          badgeVariants({ variant: resolvedVariant, size, mono }),
          className,
        )}
        {...props}
      >
        {dotNode}
        <Slot.Slottable>{children}</Slot.Slottable>
      </Slot.Root>
    );
  }

  return (
    <KitBadge
      tone={kitToneMap[resolvedVariant]}
      data-variant={resolvedVariant}
      className={cn('gap-1.5', badgeVariants({ variant: resolvedVariant, size, mono }), className)}
      {...props}
    >
      {dotNode}
      {children}
    </KitBadge>
  );
}

export type { BadgeProps };
export { Badge, badgeVariants };
