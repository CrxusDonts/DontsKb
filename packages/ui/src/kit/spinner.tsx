import type { ComponentProps } from 'react';
import { cn } from './cn';

type SpinnerProps = Omit<ComponentProps<'svg'>, 'children'> & {
  size?: 'sm' | 'md';
  label?: string;
};

/** Supply a label for a standalone status. Beside status text or inside a named button the ring is decorative. */
export function Spinner({ size = 'sm', label, className, ...props }: SpinnerProps) {
  return (
    <svg
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-slot="spinner"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      className={cn('inline-block shrink-0 motion-safe:animate-spin', size === 'md' ? 'size-6' : 'size-4', className)}
      {...props}
    >
      <circle cx="12" cy="12" r="9" strokeOpacity=".2" />
      <path d="M12 3a9 9 0 0 1 9 9" strokeLinecap="round" />
    </svg>
  );
}
