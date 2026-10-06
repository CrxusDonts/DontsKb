import { type RefObject, useLayoutEffect, useRef, useState } from 'react';

/** Presence is visual only: callers release layout and interaction as soon as open is false. */
export function useContextPanelMotion(open: boolean, root: RefObject<HTMLElement | null>) {
  const [present, setPresent] = useState(open);
  const active = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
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
    if (preference?.matches || !element.animate) {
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
    const change = () => {
      if (preference?.matches) finish();
    };
    preference?.addEventListener?.('change', change);
    return () => {
      animation.onfinish = null;
      preference?.removeEventListener?.('change', change);
    };
  }, [open, root]);
  useLayoutEffect(() => () => active.current?.cancel(), []);
  return open || present;
}
