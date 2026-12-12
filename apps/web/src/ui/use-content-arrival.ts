import { useLayoutEffect, useRef } from 'react';
import { prefersReducedMotion, REDUCED_MOTION_QUERY, subscribeMediaQuery } from './use-media-query';

const activeArrival = '[data-content-arrival]';
const duration = 140;

/** A burst of navigation shares one fade on the live surface, even across pending states. */
export function useContentArrival<T extends HTMLElement = HTMLDivElement>(identity: string | null) {
  const ref = useRef<T>(null);
  const lastChange = useRef(-Infinity);
  const active = useRef<{ element: T; stop: () => void } | null>(null);
  useLayoutEffect(
    () => () => {
      active.current?.stop();
      lastChange.current = -Infinity;
    },
    [],
  );
  useLayoutEffect(() => {
    const element = ref.current;
    if (active.current && active.current.element !== element) active.current.stop();
    if (!identity || !element?.animate || prefersReducedMotion()) return;
    // The shell and an inner surface (e.g. Settings) can arrive in the same commit.
    if (element.parentElement?.closest(activeArrival) || element.querySelector(activeArrival)) return;
    // Repeated shortcuts can span several fade durations. Start again only after a pause.
    const now = performance.now();
    const rapid = now - lastChange.current < duration;
    lastChange.current = now;
    if (rapid || active.current) return;
    const animation = element.animate([{ opacity: 0.9 }, { opacity: 1 }], {
      duration,
      easing: 'ease-out',
    });
    element.dataset.contentArrival = '';
    const clear = () => {
      if (active.current?.stop !== stop) return;
      active.current = null;
      delete element.dataset.contentArrival;
      unsubscribe();
    };
    const stop = () => {
      clear();
      animation.cancel();
    };
    const unsubscribe = subscribeMediaQuery(REDUCED_MOTION_QUERY, stop);
    active.current = { element, stop };
    animation.onfinish = animation.oncancel = clear;
  }, [identity]);
  return ref;
}
