// Adapted from beUI tabs (MIT); see ./beui/LICENSE.
import { motion, useReducedMotion } from 'motion/react';
import { type PointerEventHandler, type ReactNode, useId, useRef } from 'react';
import { twMerge } from 'tailwind-merge';

export interface SegmentItem<T extends string> {
  value: T;
  label: ReactNode;
  ariaLabel?: string | undefined;
  disabled?: boolean | undefined;
  title?: string | undefined;
  ariaDisabled?: boolean | undefined;
  className?: string | undefined;
}

export function SegmentedControl<T extends string>({
  label,
  value,
  items,
  onChange,
  disabled = false,
  className,
  onPointerDown,
}: {
  label: string;
  value: T;
  items: readonly SegmentItem<T>[];
  onChange: (value: T) => void;
  disabled?: boolean | undefined;
  className?: string | undefined;
  onPointerDown?: PointerEventHandler<HTMLButtonElement> | undefined;
}) {
  const id = useId();
  const reduced = useReducedMotion();
  const refs = useRef(new Map<T, HTMLButtonElement>());
  return (
    <div
      role="group"
      aria-label={label}
      className={twMerge('isolate inline-flex min-w-0 items-center gap-1 rounded-lg bg-panel p-1', className)}
    >
      {items.map(item => (
        <button
          key={item.value}
          ref={node => {
            if (node) refs.current.set(item.value, node);
            else refs.current.delete(item.value);
          }}
          type="button"
          disabled={disabled || item.disabled}
          aria-label={item.ariaLabel}
          aria-disabled={item.ariaDisabled || undefined}
          aria-pressed={value === item.value}
          title={item.title}
          onPointerDown={onPointerDown}
          onClick={() => {
            if (!item.ariaDisabled && value !== item.value) onChange(item.value);
          }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
              return;
            const enabled = items.filter(choice => !choice.disabled && !choice.ariaDisabled);
            if (disabled || enabled.length === 0) return;
            event.preventDefault();
            const current = enabled.findIndex(choice => choice.value === item.value);
            const index =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? enabled.length - 1
                  : (current + (event.key === 'ArrowRight' ? 1 : -1) + enabled.length) % enabled.length;
            const next = enabled[index]!;
            refs.current.get(next.value)?.focus();
            if (next.value !== value) onChange(next.value);
          }}
          className={twMerge(
            'relative min-h-8 min-w-0 flex-1 whitespace-nowrap rounded-md border-0 bg-transparent px-3 py-1.5 text-xs font-medium text-muted transition-colors hover:text-foreground aria-pressed:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-45 pointer-coarse:min-h-11',
            item.className,
          )}
        >
          {value === item.value ? (
            <motion.span
              layoutId={`${id}-selection`}
              className="absolute inset-0 -z-1 rounded-md border border-solid border-subtle bg-raised shadow-sm"
              transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 360, damping: 32, mass: 0.6 }}
            />
          ) : null}
          {item.label}
        </button>
      ))}
    </div>
  );
}
