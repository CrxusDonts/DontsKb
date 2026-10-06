import { SpinnerGapIcon } from '@phosphor-icons/react';
import type { ComponentProps } from 'react';
import { twMerge } from 'tailwind-merge';
import { usePressFeedback } from './beui/press-feedback';

const variants = {
  primary: 'ui-button-primary border-[var(--accent-border)] bg-accent text-accent-contrast hover:bg-accent-hover',
  secondary: 'border-control bg-raised text-foreground hover:bg-hover',
  ghost: 'border-transparent bg-transparent text-muted hover:bg-hover hover:text-foreground',
  danger: 'border-control bg-transparent text-danger hover:bg-hover',
};
const sizes = {
  sm: 'min-h-8 px-3 py-1.5 text-xs pointer-coarse:min-h-11',
  md: 'min-h-10 px-3.5 py-2 text-sm pointer-coarse:min-h-11',
  icon: 'size-10 shrink-0 p-2 pointer-coarse:size-11',
};
export function buttonClassName({
  variant = 'secondary',
  size = 'md',
  className = '',
}: {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  className?: string;
} = {}) {
  return twMerge(
    `relative box-border inline-flex items-center justify-center gap-2 rounded-lg border border-solid font-medium leading-5 transition-colors duration-[var(--motion-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-45 ${variants[variant]} ${sizes[size]} ${className}`,
  );
}
export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  busy = false,
  disabled,
  children,
  onPointerDown,
  onPointerUp,
  onPointerCancel,
  onPointerLeave,
  ...props
}: ComponentProps<'button'> & { variant?: keyof typeof variants; size?: keyof typeof sizes; busy?: boolean }) {
  const press = usePressFeedback();
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || props['aria-busy']}
      onPointerDown={event => {
        onPointerDown?.(event);
        press(event, true);
      }}
      onPointerUp={event => {
        onPointerUp?.(event);
        press(event, false);
      }}
      onPointerCancel={event => {
        onPointerCancel?.(event);
        press(event, false);
      }}
      onPointerLeave={event => {
        onPointerLeave?.(event);
        press(event, false);
      }}
      className={buttonClassName({ variant, size, className })}
    >
      {busy ? <SpinnerGapIcon className="shrink-0 motion-safe:animate-spin" size={16} aria-hidden="true" /> : null}
      {children}
    </button>
  );
}
