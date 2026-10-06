/** BeUI switch track/thumb adapted to native input semantics. MIT: beui/LICENSE. */
import { motion, useReducedMotion } from 'motion/react';
import { useState, type ComponentProps } from 'react';
import { twMerge } from 'tailwind-merge';

export function Switch({ className, onChange, ...props }: ComponentProps<'input'>) {
  const [internal, setInternal] = useState(props.defaultChecked ?? false);
  const checked = props.checked ?? internal;
  const reduce = useReducedMotion();
  return (
    <span className={twMerge('relative inline-flex h-11 w-12 shrink-0 items-center align-middle', className)}>
      <input
        {...props}
        type="checkbox"
        role="switch"
        onChange={event => {
          if (props.checked === undefined) setInternal(event.target.checked);
          onChange?.(event);
        }}
        className="peer absolute inset-0 m-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute h-7 w-12 rounded-full bg-[var(--border-strong)] peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-disabled:opacity-50"
      />
      <motion.span
        initial={false}
        animate={{ x: checked ? 24 : 4 }}
        transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 800, damping: 80, mass: 4 }}
        className="pointer-events-none relative block size-5 rounded-full bg-raised shadow-sm peer-disabled:opacity-50"
        aria-hidden="true"
      />
    </span>
  );
}
