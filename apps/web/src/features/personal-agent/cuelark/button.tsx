'use client';

import { Button as KitButton } from '@dontskb/ui/kit/button';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { cuePing } from './motion';
import { cn } from './utils';

const buttonVariants = cva('relative overflow-hidden rounded-full pointer-coarse:overflow-visible', {
  variants: {
    variant: {
      primary: 'bg-kb-glow text-kb-on-glow hover:bg-kb-glow-hover',
      secondary: '',
      outline: 'kb-glass-chrome text-kb-ink hover:bg-kb-surface/90 dark:hover:bg-kb-well/85',
      ghost: '',
      destructive:
        'bg-kb-danger-solid font-semibold text-kb-on-danger shadow-none hover:bg-kb-danger-solid/90 focus-visible:ring-kb-danger/40',
      link: 'h-auto rounded-none border-transparent bg-transparent px-0 text-foreground underline decoration-border underline-offset-4 hover:bg-transparent hover:decoration-foreground',
    },
    size: {
      xs: "h-ctl-xs gap-1 rounded-full px-2.5 text-xs pointer-coarse:min-h-0 pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-[''] [&_svg:not([class*='size-'])]:size-3.5",
      sm: "h-ctl-sm gap-1 rounded-full px-3 text-[0.8125rem] pointer-coarse:min-h-0 pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-[''] [&_svg:not([class*='size-'])]:size-3.5",
      md: 'h-ctl-md rounded-full px-3.5',
      lg: 'h-ctl-lg gap-2 rounded-full px-5',
      icon: "size-ctl-md rounded-full px-0 pointer-coarse:min-h-0 pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']",
      'icon-sm':
        "size-ctl-sm rounded-full px-0 pointer-coarse:min-h-0 pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']",
      'icon-lg': 'size-ctl-lg rounded-full px-0',
    },
    pill: {
      true: 'rounded-full',
    },
  },
  compoundVariants: [
    { variant: 'link', className: 'h-auto px-0' },
    { pill: true, size: 'md', className: 'px-4' },
    { pill: true, size: 'lg', className: 'px-5' },
  ],
  defaultVariants: { variant: 'primary', size: 'md' },
});

const kitVariantMap = {
  primary: 'primary',
  secondary: 'secondary',
  outline: 'secondary',
  ghost: 'ghost',
  destructive: 'danger',
  link: 'ghost',
} as const;

const kitSizeMap = {
  xs: 'sm',
  sm: 'sm',
  md: 'md',
  lg: 'lg',
  icon: 'md',
  'icon-sm': 'sm',
  'icon-lg': 'lg',
} as const;

type ButtonProps = React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    /** Render the child element (e.g. a link) with button styles instead of a `<button>`. */
    asChild?: boolean;
    /** Shows a spinner, keeps the button's width, sets `aria-busy` and blocks clicks. */
    loading?: boolean;
    /** A keyboard shortcut hint rendered inside the button, e.g. `"⌘K"`. */
    kbd?: React.ReactNode;
    /** The ring that ripples out from the press point (WAAPI, follows `--cl-motion`). */
    ping?: boolean;
  };

function Button({
  className,
  variant = 'primary',
  size = 'md',
  pill,
  asChild = false,
  loading = false,
  kbd,
  ping = variant !== 'link',
  disabled,
  children,
  onPointerDown,
  onClick,
  ...props
}: ButtonProps) {
  const resolvedVariant = variant ?? 'primary';
  const resolvedSize = size ?? 'md';

  return (
    <KitButton
      variant={kitVariantMap[resolvedVariant]}
      size={kitSizeMap[resolvedSize]}
      asChild={asChild}
      busy={loading}
      disabled={disabled}
      data-variant={resolvedVariant}
      data-size={resolvedSize}
      className={cn(buttonVariants({ variant: resolvedVariant, size: resolvedSize, pill }), className)}
      onPointerDown={e => {
        onPointerDown?.(e);
        if (ping && !e.defaultPrevented && e.pointerType !== 'touch') cuePing(e.currentTarget, e);
      }}
      onClick={e => {
        onClick?.(e);
        // Keyboard activation (Enter/Space) reports detail 0: ping from the center.
        if (ping && e.detail === 0 && !e.defaultPrevented) cuePing(e.currentTarget, { clientX: 0, clientY: 0 });
      }}
      {...props}
    >
      {asChild ? (
        children
      ) : (
        <>
          {children}
          {kbd != null && (
            <kbd data-slot="kbd" className="cue-kbd -me-1.5">
              {kbd}
            </kbd>
          )}
        </>
      )}
    </KitButton>
  );
}

export type { ButtonProps };
export { Button, buttonVariants };
