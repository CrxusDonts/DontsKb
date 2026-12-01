import { useLayoutEffect, useRef } from 'react';

/** Animate the destination in place. The existing scroll container, selection and focus stay live. */
export function useContentArrival<T extends HTMLElement = HTMLDivElement>(identity: string | null) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!identity || !element?.animate || preference?.matches) return;
    // All targets are positioned relatively. A relative offset preserves the
    // containing block of fixed editor controls, unlike a transform on main.
    const animation = element.animate(
      [
        { opacity: 0.62, top: '5px' },
        { opacity: 1, top: '0px' },
      ],
      { duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
    );
    const stop = () => animation.cancel();
    preference?.addEventListener?.('change', stop);
    return () => {
      preference?.removeEventListener?.('change', stop);
      animation.cancel();
    };
  }, [identity]);
  return ref;
}
