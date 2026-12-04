import { type RefObject, useLayoutEffect, useRef } from 'react';
import { usePrefersReducedMotion } from '../../../ui/use-media-query';

/** FLIP only visible row contents, so dnd-kit and reveal retain the real row geometry. */
export function usePageTreeMotion(root: RefObject<HTMLDivElement | null>, membership: string, dragging: boolean) {
  const previous = useRef(new Map<string, number>());
  const active = useRef(new Map<HTMLElement, Animation>());
  const reducedMotion = usePrefersReducedMotion();
  useLayoutEffect(() => {
    const stop = () => {
      for (const animation of active.current.values()) animation.cancel();
      active.current.clear();
    };
    if (reducedMotion) stop();
    return stop;
  }, [reducedMotion]);
  useLayoutEffect(() => {
    const rows = Array.from(root.current?.querySelectorAll<HTMLElement>('[data-page-id]') ?? []);
    const next = new Map<string, number>();
    const scroll = root.current?.closest<HTMLElement>('.page-tree-scroll');
    const viewport = scroll?.getBoundingClientRect();
    // Batch reads once per membership change; there is no per-frame measurement.
    const samples = rows.map(row => {
      const content = row.querySelector<HTMLElement>('.sortable-page-row-content')!;
      const top = row.offsetTop;
      const bounds = row.getBoundingClientRect();
      const translate = active.current.has(content) ? getComputedStyle(content).transform : 'none';
      const offset = translate === 'none' ? 0 : new DOMMatrixReadOnly(translate).m42;
      next.set(row.dataset.pageId!, top);
      return { row, content, top, bounds, offset };
    });
    const changed = next.size !== previous.current.size || [...next.keys()].some(id => !previous.current.has(id));
    for (const animation of active.current.values()) animation.cancel();
    active.current.clear();
    for (const { row, content, top, bounds, offset } of samples) {
      if (!changed || dragging || reducedMotion || !content.animate || previous.current.size === 0) continue;
      if (viewport && (bounds.bottom < viewport.top || bounds.top > viewport.bottom)) continue;
      const old = previous.current.get(row.dataset.pageId!);
      const delta = old === undefined ? 0 : old - top + offset;
      const frames =
        old === undefined
          ? [
              { transform: 'translateY(6px)', opacity: 0 },
              { transform: 'translateY(0)', opacity: 1 },
            ]
          : delta !== 0
            ? [{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }]
            : null;
      if (!frames) continue;
      const animation = content.animate(frames, { duration: 200, easing: 'ease-out' });
      active.current.set(content, animation);
      animation.onfinish = () => {
        if (active.current.get(content) === animation) active.current.delete(content);
      };
    }
    previous.current = next;
  }, [root, membership, dragging]);
}
