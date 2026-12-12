import { type DialogOrigin, measureDialogOrigin } from '@dontskb/ui/kit/dialog';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../../../ui/use-media-query';
import { findCaptureCard, focusCaptureCard } from '../listing/capture-card';

/** A column change can move the card to a new parent. Resolve by id for both focus and geometry. */
export function useCaptureMotion(activeId: string | null, split: boolean) {
  const root = useRef<HTMLDivElement>(null);
  const [origin, setOrigin] = useState<DialogOrigin>();
  const pendingFocus = useRef<string | null>(null);
  const openedHere = useRef(false);
  const prepare = useCallback((id: string, inline: boolean) => {
    pendingFocus.current = null;
    openedHere.current = true;
    setOrigin(inline ? undefined : measureDialogOrigin(findCaptureCard(root.current, id), 'top'));
  }, []);

  const leave = useCallback(
    (id: string, inline: boolean) => {
      if (!openedHere.current) return;
      pendingFocus.current = id;
      if (origin && !inline) setOrigin(measureDialogOrigin(findCaptureCard(root.current, id), 'top'));
      openedHere.current = false;
    },
    [origin],
  );

  const restore = useCallback(() => {
    const id = pendingFocus.current;
    pendingFocus.current = null;
    if (id) setOrigin(undefined);
    const host = root.current;
    if (!id || !host?.isConnected || host.closest('[inert]')) return;
    const focused = document.activeElement;
    // Some browsers keep the close button focused until after the first inert frame.
    if (
      focused === host ||
      focused === document.body ||
      (host.contains(focused) && focused?.closest('[data-capture-open], [inert]'))
    ) {
      focusCaptureCard(host, id);
    }
  }, []);

  // Keep the reader (without keyboard handlers or polling) through the actual slide, even on reversal.
  const [splitId, setSplitId] = useState(split ? activeId : null);
  if (split && activeId !== splitId) setSplitId(activeId);
  useLayoutEffect(() => {
    if (split || !splitId) return;
    const surface = root.current?.querySelector('[data-slot="inline-side-panel-surface"]');
    const slides = surface?.getAnimations?.() ?? [];
    if (!slides.length) {
      setSplitId(null);
      return;
    }
    let cancelled = false;
    void Promise.allSettled(slides.map(animation => animation.finished)).then(() => {
      if (!cancelled) setSplitId(null);
    });
    return () => {
      cancelled = true;
    };
  }, [split, splitId]);

  const wasSplit = useRef(split);
  useLayoutEffect(() => {
    const closingSplit = wasSplit.current && !activeId;
    wasSplit.current = split;
    if (!activeId) openedHere.current = false;
    if (split || (!activeId && !pendingFocus.current)) setOrigin(undefined);
    if (closingSplit) {
      const frame = requestAnimationFrame(restore);
      return () => cancelAnimationFrame(frame);
    }
  }, [activeId, split, restore]);

  return { root, prepare, leave, restore, origin, splitId };
}

/** Only flip an already open reader. A late network result never starts a second entrance. */
export function useCaptureTurn(id: string | null, index: number, ready: boolean, agent: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef({ id, index, agent });
  const reduced = usePrefersReducedMotion();
  const active = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const last = previous.current;
    if (!id || reduced) {
      active.current?.cancel();
      active.current = null;
    }
    if (!ready && id && last.id) return;
    previous.current = { id, index, agent };
    const el = ref.current;
    if (!el?.animate || !id || !last.id || reduced || (last.id === id && last.agent === agent)) return;
    if (active.current?.playState === 'running' && (active.current.effect as KeyframeEffect | null)?.target === el)
      return;
    active.current?.cancel();
    const x = last.id === id ? 0 : index < last.index ? -10 : 10;
    active.current = el.animate(
      [
        { opacity: 0.72, translate: x + 'px' },
        { opacity: 1, translate: '0px' },
      ],
      {
        duration: 160,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    );
  }, [id, index, ready, agent, reduced]);
  useLayoutEffect(() => () => active.current?.cancel(), []);
  return ref;
}
