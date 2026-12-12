import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from './motion';

/** The trigger owns expansion and labeling. Keep children only until the visual exit ends. */
export function DisclosureBody({ open, id, children }: { open: boolean; id?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const motion = useRef<Animation | null>(null);
  const previous = useRef(open);
  const [present, setPresent] = useState(open);
  const reduced = usePrefersReducedMotion();

  useLayoutEffect(() => {
    const el = ref.current;
    const changed = previous.current !== open;
    previous.current = open;
    if (!el?.animate || reduced) {
      motion.current?.cancel();
      motion.current = null;
      setPresent(open);
      return;
    }
    if (!changed) return;

    // Capture the interrupted frame before measuring the unconstrained body.
    const active = motion.current;
    const from = active ? el.getBoundingClientRect().height : open ? 0 : el.getBoundingClientRect().height;
    active?.cancel();
    const height = el.getBoundingClientRect().height;
    if (!height) {
      setPresent(open);
      motion.current = null;
      return;
    }
    if (open) setPresent(true);
    const to = open ? height : 0;
    const style = (size: number) => ({ height: size + 'px', opacity: Math.min(1, size / height), overflow: 'clip' });
    const animation = el.animate([style(from), style(to)], {
      duration: (open ? 300 : 140) * Math.min(1, Math.abs(to - from) / height),
      easing: open ? 'cubic-bezier(0.22, 1, 0.36, 1)' : 'ease-in',
      fill: 'both',
    });
    motion.current = animation;
    animation.onfinish = () => {
      if (motion.current !== animation) return;
      motion.current = null;
      animation.cancel();
      setPresent(open);
    };
  }, [open, reduced]);

  useLayoutEffect(() => () => motion.current?.cancel(), []);
  return (
    <div
      ref={ref}
      id={id}
      data-slot="disclosure-body"
      data-state={open ? 'open' : 'closed'}
      hidden={!open && !present}
      inert={!open}
      aria-hidden={!open || undefined}
    >
      {(open || present) && children}
    </div>
  );
}
