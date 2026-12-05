import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from './cn';
import { Spinner } from './spinner';

export const buttonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-kb-control border border-transparent font-medium',
    'transition-[color,background-color,border-color,box-shadow,transform] duration-(--kb-dur-fast) ease-(--kb-ease-out) select-none cursor-pointer active:scale-[0.985] motion-reduce:active:scale-100',
    'focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-kb-ring',
    'disabled:pointer-events-none disabled:opacity-50',
    '[&_svg]:size-4 [&_svg]:shrink-0',
  ],
  {
    variants: {
      variant: {
        primary: 'bg-kb-primary text-kb-on-primary shadow-xs hover:bg-kb-primary-hover',
        secondary:
          'border-kb-line/70 bg-kb-surface text-kb-fg shadow-kb-card hover:border-kb-line-strong/80 hover:bg-kb-subtle dark:hover:bg-kb-control/55',
        ghost: 'bg-transparent text-kb-fg hover:bg-kb-hover',
        danger: 'bg-kb-danger-tint text-kb-danger hover:bg-kb-danger-tint/80',
      },
      size: {
        sm: "relative h-7 px-2.5 text-[12px] pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']",
        md: 'h-8 px-3 text-[13px] pointer-coarse:min-h-9',
        lg: 'h-10 px-4.5 text-[14px]',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export type ButtonProps = ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean; busy?: boolean };

export function Button({
  className,
  variant,
  size,
  asChild = false,
  busy = false,
  disabled,
  type,
  children,
  'aria-busy': ariaBusy,
  ...props
}: ButtonProps) {
  const Component = asChild ? Slot.Root : 'button';
  const pending = busy || ariaBusy === true || ariaBusy === 'true';
  return (
    <Component
      data-slot="button"
      disabled={disabled || busy}
      aria-busy={pending || undefined}
      type={asChild ? undefined : (type ?? 'button')}
      className={cn(buttonVariants({ variant, size }), pending && !asChild && 'relative', className)}
      {...props}
    >
      {pending && !asChild ? (
        <>
          <span className="inline-flex items-center justify-center gap-[inherit] opacity-0">{children}</span>
          <Spinner className="pointer-events-none absolute inset-0 m-auto" />
        </>
      ) : (
        children
      )}
    </Component>
  );
}

const iconSizes = { sm: 'size-7 px-0 rounded-kb-menu-item', md: 'size-8 px-0 rounded-kb-control' } as const;

export type IconButtonProps = Omit<ButtonProps, 'size' | 'children' | 'asChild'> & {
  label: string;
  icon: ReactNode;
  size?: keyof typeof iconSizes;
};

export function IconButton({ label, icon, size = 'md', variant = 'ghost', className, ...props }: IconButtonProps) {
  return (
    <Button
      aria-label={label}
      variant={variant}
      size={size}
      className={cn(
        variant === 'ghost' && 'text-kb-fg-muted hover:text-kb-fg',
        iconSizes[size],
        "relative pointer-coarse:min-h-0 pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']",
        className,
      )}
      {...props}
    >
      {icon}
    </Button>
  );
}
