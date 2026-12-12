import { type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { prefersReducedMotion, REDUCED_MOTION_QUERY, subscribeMediaQuery } from '../../../ui/use-media-query';

/** Presence is visual only: callers release layout and interaction as soon as open is false. */
export function useContextPanelMotion(open: boolean, root: RefObject<HTMLElement | null>, embedded: boolean) {
  const [present, setPresent] = useState(open);
  const active = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    // Drawers and inline side panels already animate their own container.
    if (embedded) {
      active.current?.cancel();
      active.current = null;
      setPresent(open);
      return;
    }
    const element = root.current;
    if (!element) return;
    const previous = active.current;
    const style = previous ? getComputedStyle(element) : null;
    const from = style
      ? { transform: style.transform, opacity: style.opacity }
      : open
        ? { transform: 'translateX(16px)', opacity: 0 }
        : { transform: 'translateX(0)', opacity: 1 };
    previous?.cancel();
    active.current = null;
    if (open) setPresent(true);
    if (prefersReducedMotion() || !element.animate) {
      if (!open) setPresent(false);
      return;
    }
    const animation = element.animate(
      [from, open ? { transform: 'translateX(0)', opacity: 1 } : { transform: 'translateX(16px)', opacity: 0 }],
      { duration: 200, easing: 'ease-out', fill: 'both' },
    );
    active.current = animation;
    const finish = () => {
      if (active.current !== animation) return;
      active.current = null;
      animation.cancel();
      if (!open) setPresent(false);
    };
    animation.onfinish = finish;
    const unsubscribe = subscribeMediaQuery(REDUCED_MOTION_QUERY, finish);
    return () => {
      unsubscribe();
      animation.onfinish = null;
    };
  }, [open, root, embedded]);
  useLayoutEffect(() => () => active.current?.cancel(), []);
  return open || (!embedded && present);
}
