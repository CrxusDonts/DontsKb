import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from './cn';
import { Spinner } from './spinner';

const glassChromeVariant = 'kb-glass-chrome text-kb-ink hover:bg-kb-glass-solid/90 dark:hover:bg-kb-well/85';

export const buttonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-transparent font-medium',
    'transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--kb-dur-fast) ease-(--kb-ease-out) select-none cursor-pointer active:scale-[0.97] active:opacity-70 motion-reduce:active:scale-100 motion-reduce:active:opacity-100',
    'focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-kb-ring',
    'disabled:pointer-events-none disabled:opacity-50',
    '[&_svg]:size-4 [&_svg]:shrink-0',
  ],
  {
    variants: {
      variant: {
        primary:
          'border-[0.5px] border-kb-rim-flat bg-kb-glow font-semibold text-kb-on-glow shadow-[inset_0_0.5px_0_0_var(--kb-rim-top),var(--kb-shadow-glass-layer)] hover:bg-kb-glow-hover forced-colors:border-ButtonText',
        secondary: glassChromeVariant,
        glass: glassChromeVariant,
        ghost: 'bg-transparent text-kb-ink hover:bg-kb-hover',
        danger:
          'bg-kb-danger-solid font-semibold text-kb-on-danger hover:bg-kb-danger-solid/90 forced-colors:border-ButtonText',
      },
      size: {
        sm: "relative h-7 px-3 text-[12px] pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']",
        md: 'h-8 px-3.5 text-[13px] pointer-coarse:min-h-9',
        lg: 'h-10 px-5 text-[14px]',
        xl: 'h-[50px] px-6 text-[16px] sm:text-[17px]',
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

const iconSizes = {
  sm: 'size-7 px-0 rounded-full',
  md: 'size-8 px-0 rounded-full',
  lg: 'size-10 max-md:size-11 px-0 rounded-full [&_svg]:size-5',
} as const;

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
      size={size === 'lg' ? 'lg' : size}
      className={cn(
        variant === 'ghost' && 'text-kb-ink-2 hover:text-kb-ink',
        iconSizes[size],
        'pointer-coarse:min-h-11 pointer-coarse:min-w-11',
        className,
      )}
      {...props}
    >
      {icon}
    </Button>
  );
}
