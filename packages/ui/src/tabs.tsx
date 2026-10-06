/** BeUI tabs indicator with content tab semantics (distinct from SegmentedControl). */
import { motion, useReducedMotion } from 'motion/react';
import { useRef, type ReactNode } from 'react';
import { twMerge } from 'tailwind-merge';
import { Button } from './button';

export function Tabs<T extends string>({
  id,
  label,
  value,
  items,
  onValueChange,
  className,
}: {
  id: string;
  label: string;
  value: T;
  items: readonly { value: T; label: ReactNode; disabled?: boolean }[];
  onValueChange: (value: T) => void;
  className?: string;
}) {
  const refs = useRef(new Map<T, HTMLButtonElement>());
  const reduce = useReducedMotion();
  const enabled = items.filter(item => !item.disabled);
  return (
    <div
      role="tablist"
      aria-label={label}
      className={twMerge('isolate flex gap-1 rounded-lg border border-solid border-subtle bg-surface p-1', className)}
    >
      {items.map(item => (
        <Button
          key={item.value}
          ref={node => {
            if (node) refs.current.set(item.value, node);
            else refs.current.delete(item.value);
          }}
          variant="ghost"
          role="tab"
          id={`${id}-${item.value}`}
          aria-selected={value === item.value}
          aria-controls={value === item.value ? `${id}-panel` : undefined}
          disabled={item.disabled ?? false}
          tabIndex={value === item.value ? 0 : -1}
          className="relative min-h-11 min-w-0 flex-1 gap-1 rounded-md border-0 px-1 text-[13px] whitespace-nowrap aria-selected:font-medium aria-selected:text-accent"
          onClick={() => onValueChange(item.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
            const index = enabled.findIndex(candidate => candidate.value === item.value);
            const next =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? enabled.length - 1
                  : event.key === 'ArrowRight'
                    ? (index + 1) % enabled.length
                    : event.key === 'ArrowLeft'
                      ? (index - 1 + enabled.length) % enabled.length
                      : null;
            if (next === null || !enabled[next]) return;
            event.preventDefault();
            onValueChange(enabled[next].value);
            refs.current.get(enabled[next].value)?.focus();
          }}
        >
          {value === item.value && (
            <motion.span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 -z-10 rounded-md bg-selected"
              layoutId={`${id}-indicator`}
              transition={reduce ? { duration: 0 } : { duration: 0.14 }}
            />
          )}
          <span>{item.label}</span>
        </Button>
      ))}
    </div>
  );
}
