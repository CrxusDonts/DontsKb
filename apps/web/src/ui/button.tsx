import { twMerge } from 'tailwind-merge';
import type { ComponentProps } from 'react';

const variants = {
  primary: 'border-transparent bg-accent text-accent-contrast hover:bg-accent-hover',
  secondary: 'border-subtle bg-raised text-foreground hover:bg-hover',
  ghost: 'border-transparent bg-transparent text-muted hover:bg-hover hover:text-foreground',
  danger: 'border-subtle bg-transparent text-danger hover:bg-hover',
};
const sizes = {
  sm: 'min-h-8 px-3 py-1.5 text-xs pointer-coarse:min-h-11',
  md: 'min-h-10 px-3.5 py-2 text-sm pointer-coarse:min-h-11',
  icon: 'size-10 shrink-0 p-2 pointer-coarse:size-11',
};
export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: ComponentProps<'button'> & { variant?: keyof typeof variants; size?: keyof typeof sizes }) {
  return (
    <button
      {...props}
      type={type}
      className={twMerge(
        `inline-flex items-center justify-center gap-2 rounded-lg border border-solid font-medium leading-5 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-45 ${variants[variant]} ${sizes[size]} ${className}`,
      )}
    />
  );
}
