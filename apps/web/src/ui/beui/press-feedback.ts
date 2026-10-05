// Adapted from beUI button-base (MIT). See LICENSE and README.md in this directory.
import { animate, useReducedMotion } from 'motion/react';
import type { PointerEvent } from 'react';

export const pressSpring = { type: 'spring', stiffness: 500, damping: 30, mass: 0.6 } as const;

/** Native buttons keep their DOM event/ref contract; only their visual press is animated. */
export function usePressFeedback() {
  const reduced = useReducedMotion();
  return (event: PointerEvent<HTMLButtonElement>, pressed: boolean) => {
    if (reduced || event.defaultPrevented || event.currentTarget.disabled) return;
    animate(event.currentTarget, { scale: pressed ? 0.98 : 1 }, pressSpring);
  };
}
