/** BeUI checkbox mark/transition adapted to a native form input. MIT: beui/LICENSE. */
import { CheckIcon, MinusIcon } from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'motion/react';
import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { twMerge } from 'tailwind-merge';

export function Checkbox({
  mixed = false,
  className,
  ref,
  onChange,
  ...props
}: ComponentProps<'input'> & { mixed?: boolean }) {
  const [internal, setInternal] = useState(props.defaultChecked ?? false);
  const checked = props.checked ?? internal;
  const node = useRef<HTMLInputElement>(null);
  const reduce = useReducedMotion();
  useLayoutEffect(() => {
    if (node.current) node.current.indeterminate = mixed;
  }, [mixed, props.checked]);
  return (
    <span
      className={twMerge(
        'relative inline-flex size-5 shrink-0 items-center justify-center align-middle pointer-coarse:size-11',
        className,
      )}
    >
      <input
        {...props}
        ref={element => {
          node.current = element;
          if (typeof ref === 'function') return ref(element);
          if (ref) ref.current = element;
        }}
        type="checkbox"
        onChange={event => {
          if (props.checked === undefined) setInternal(event.target.checked);
          onChange?.(event);
        }}
        aria-checked={mixed ? 'mixed' : checked}
        className="peer absolute inset-0 m-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute size-5 rounded-md border border-solid border-control bg-raised peer-checked:border-accent peer-checked:bg-accent peer-indeterminate:border-accent peer-indeterminate:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-disabled:opacity-50"
      />
      <motion.span
        initial={false}
        animate={{ opacity: checked || mixed ? 1 : 0 }}
        transition={{ duration: reduce ? 0 : 0.14 }}
        className="pointer-events-none relative flex text-accent-contrast peer-disabled:opacity-50"
        aria-hidden="true"
      >
        {mixed ? <MinusIcon size={14} weight="bold" /> : <CheckIcon size={14} weight="bold" />}
      </motion.span>
    </span>
  );
}
