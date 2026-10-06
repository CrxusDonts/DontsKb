/** Adapted from beui.dev/r/select (MIT, 2026-10-06). See LICENSE and README. */
import { CaretDownIcon, CheckIcon } from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import type { ComponentProps } from 'react';
import { twMerge } from 'tailwind-merge';

export function SelectTrigger({
  open,
  variant,
  children,
  className,
  ...props
}: ComponentProps<'button'> & {
  open: boolean;
  variant: 'default' | 'ghost';
}) {
  const reduce = useReducedMotion();
  return (
    <button
      {...props}
      type="button"
      data-state={open ? 'open' : 'closed'}
      data-variant={variant}
      className={twMerge(
        'brand-select-trigger inline-flex min-h-10 min-w-0 max-w-full items-center justify-between gap-2 rounded-lg border border-solid border-control bg-raised px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-hover data-[state=open]:border-strong disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus pointer-coarse:min-h-11',
        variant === 'ghost' && 'border-transparent bg-transparent text-muted',
        className,
      )}
    >
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
      <motion.span
        className="flex shrink-0 text-muted"
        animate={{ rotate: open ? 180 : 0 }}
        transition={{ duration: reduce ? 0 : 0.14 }}
      >
        <CaretDownIcon size={14} aria-hidden="true" />
      </motion.span>
    </button>
  );
}

export function SelectPanel({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      {...props}
      contentEditable={false}
      className={twMerge(
        'brand-select-content z-[1000] box-border overflow-auto rounded-xl border border-solid border-subtle bg-raised p-1 font-ui text-sm leading-relaxed text-foreground shadow-[var(--shadow-overlay)]',
        className,
      )}
    />
  );
}

export function SelectOption({
  selected,
  children,
  className,
  ...props
}: ComponentProps<'button'> & { selected: boolean }) {
  return (
    <button
      {...props}
      type="button"
      role="option"
      aria-selected={selected}
      className={twMerge(
        'brand-select-item flex min-h-9 w-full items-center justify-between gap-3 rounded-lg border-0 bg-transparent px-3 py-2 text-left text-foreground outline-none hover:bg-hover focus:bg-hover focus:shadow-[inset_0_0_0_1px_var(--border-strong)] disabled:opacity-50 pointer-coarse:min-h-11',
        selected && 'bg-selected font-medium text-accent',
        className,
      )}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2 [overflow-wrap:anywhere]">{children}</span>
      {selected && <CheckIcon size={16} className="shrink-0" aria-hidden="true" />}
    </button>
  );
}
