'use client';

import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type * as React from 'react';

import { cn } from './utils';

const cardVariants = cva('relative flex min-w-0 flex-col gap-card rounded-kb-panel py-card text-kb-ink', {
  variants: {
    variant: {
      outline: 'kb-glass-panel',
      raised: 'kb-glass-panel',
      inset: 'rounded-kb-tile border border-dashed border-kb-hairline bg-kb-well/55',
      ghost: 'border-transparent bg-transparent',
    },
    interactive: {
      true: 'transition-[border-color,box-shadow] duration-(--kb-dur-fast) ease-cue has-[a:focus-visible,button:focus-visible]:outline-2 has-[a:focus-visible,button:focus-visible]:outline-offset-2 has-[a:focus-visible,button:focus-visible]:outline-kb-amber',
    },
  },
  defaultVariants: { variant: 'outline' },
});

type CardProps = React.ComponentProps<'div'> & VariantProps<typeof cardVariants>;

function Card({ className, variant = 'outline', interactive, ...props }: CardProps) {
  return (
    <div
      data-slot="card"
      data-variant={variant}
      className={cn(cardVariants({ variant, interactive }), className)}
      {...props}
    />
  );
}

function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        'grid min-w-0 grid-cols-1 auto-rows-min grid-rows-[auto_auto] items-start gap-1.5 px-card has-data-[slot=card-action]:grid-cols-[minmax(0,1fr)_auto]',
        className,
      )}
      {...props}
    />
  );
}

/** A mono micro-label above the title, e.g. a section number or category. */
function CardLabel({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-label" className={cn('cue-label', className)} {...props} />;
}

/** Use `asChild` to render a real heading (`<h2>`, `<h3>`) for document outline and SEO. */
function CardTitle({ className, asChild = false, ...props }: React.ComponentProps<'div'> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'div';
  return (
    <Comp
      data-slot="card-title"
      className={cn('text-base leading-snug font-semibold tracking-tight', className)}
      {...props}
    />
  );
}

function CardDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-description" className={cn('text-sm text-muted-foreground', className)} {...props} />;
}

function CardAction({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-action"
      className={cn('col-start-2 row-span-2 row-start-1 self-start justify-self-end', className)}
      {...props}
    />
  );
}

function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-content" className={cn('px-card', className)} {...props} />;
}

function CardFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-footer" className={cn('flex items-center gap-2 px-card', className)} {...props} />;
}

export type { CardProps };
export { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardLabel, CardTitle, cardVariants };
