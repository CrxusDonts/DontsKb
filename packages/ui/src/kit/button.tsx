import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from './cn';

export const buttonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border-0 font-medium',
    'transition-[color,background-color,border-color,box-shadow,transform] duration-(--kb-dur-fast) select-none cursor-pointer active:scale-[0.98] motion-reduce:active:scale-100',
    'focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-kb-ring',
    'disabled:pointer-events-none disabled:opacity-50',
    'pointer-coarse:min-h-11',
    '[&_svg]:size-4 [&_svg]:shrink-0',
  ],
  {
    variants: {
      variant: {
        primary: 'bg-kb-primary text-kb-on-primary hover:bg-kb-primary-hover',
        secondary: 'bg-kb-tint text-kb-tint-fg hover:bg-kb-tint/70',
        ghost: 'bg-transparent text-kb-fg hover:bg-kb-subtle',
        danger: 'bg-kb-danger-tint text-kb-danger hover:bg-kb-danger-tint/70',
      },
      size: {
        sm: 'h-7 px-3 text-[12px]',
        md: 'h-8 px-3.5 text-[13px]',
        lg: 'h-10 px-5 text-[14px]',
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
  ...props
}: ButtonProps) {
  const Component = asChild ? Slot.Root : 'button';
  return (
    <Component
      data-slot="button"
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      type={asChild ? undefined : (type ?? 'button')}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

const iconSizes = { sm: 'size-7 px-0', md: 'size-8 px-0' } as const;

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
      className={cn(iconSizes[size], 'rounded-kb-control', 'pointer-coarse:min-w-11', className)}
      {...props}
    >
      {icon}
    </Button>
  );
}
