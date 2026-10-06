import { type RefObject, useLayoutEffect, useRef } from 'react';

/** Animate surviving rows after membership changes, without animating layout dimensions. */
export function useCaptureListMotion(root: RefObject<HTMLDivElement | null>, membership: string) {
  const previous = useRef(new Map<string, { top: number; left: number }>());
  useLayoutEffect(() => {
    const elements = Array.from(root.current?.querySelectorAll<HTMLElement>('[data-capture-id]') ?? []);
    const next = new Map<string, { top: number; left: number }>();
    const animations: Animation[] = [];
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    for (const element of elements) {
      const id = element.dataset.captureId!;
      const position = { top: element.offsetTop, left: element.offsetLeft };
      next.set(id, position);
      if (preference?.matches || !element.animate || previous.current.size === 0) continue;
      const old = previous.current.get(id);
      if (old && (old.top !== position.top || old.left !== position.left)) {
        animations.push(
          element.animate(
            [
              { transform: `translate(${old.left - position.left}px, ${old.top - position.top}px)` },
              { transform: 'translate(0, 0)' },
            ],
            { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          ),
        );
      } else if (!old) {
        animations.push(element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: 'ease-out' }));
      }
    }
    previous.current = next;
    const stop = () => {
      for (const animation of animations) animation.cancel();
    };
    const change = () => {
      if (preference?.matches) stop();
    };
    preference?.addEventListener?.('change', change);
    return () => {
      stop();
      preference?.removeEventListener?.('change', change);
    };
  }, [root, membership]);
}
