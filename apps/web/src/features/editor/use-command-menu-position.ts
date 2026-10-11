import { autoUpdate, computePosition, flip, offset, shift, size, type VirtualElement } from '@floating-ui/dom';
import { useLayoutEffect, useRef } from 'react';

export function useCommandMenuPosition(anchor: VirtualElement, selectedIndex: number) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const boundary = anchor.contextElement?.closest<HTMLElement>('.workspace-main');
    let active = true;
    const revealSelection = () => {
      const item = menu.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!item) return;
      const headerHeight = menu.querySelector<HTMLElement>('.editor-command-query')?.offsetHeight ?? 0;
      const menuBox = menu.getBoundingClientRect();
      const itemBox = item.getBoundingClientRect();
      const visibleTop = menuBox.top + menu.clientTop + headerHeight + 4;
      const visibleBottom = menuBox.top + menu.clientTop + menu.clientHeight - 4;
      if (itemBox.top < visibleTop) menu.scrollTop -= Math.ceil(visibleTop - itemBox.top);
      else if (itemBox.bottom > visibleBottom) menu.scrollTop += Math.ceil(itemBox.bottom - visibleBottom);
    };
    const cleanup = autoUpdate(
      anchor,
      menu,
      () => {
        const topbarBottom = boundary?.querySelector('.workspace-topbar')?.getBoundingClientRect().bottom ?? 0;
        const viewportTop = window.visualViewport?.offsetTop ?? 0;
        const padding = { top: Math.max(8, topbarBottom - viewportTop + 8), bottom: 8, left: 8, right: 8 };
        const limits = { padding, ...(boundary ? { boundary } : {}) };
        void computePosition(anchor, menu, {
          placement: 'bottom-start',
          middleware: [
            offset(8),
            flip(limits),
            shift(limits),
            size({
              ...limits,
              apply({ availableWidth, availableHeight, elements }) {
                if (!active) return;
                Object.assign(elements.floating.style, {
                  maxWidth: `min(320px, ${Math.max(0, availableWidth)}px)`,
                  maxHeight: `min(24rem, 60vh, ${Math.max(0, availableHeight)}px)`,
                });
              },
            }),
          ],
        }).then(({ x, y, placement }) => {
          if (!active) return;
          Object.assign(menu.style, { left: `${x}px`, top: `${y}px`, visibility: 'visible' });
          menu.dataset.placement = placement;
          revealSelection();
        });
      },
      { animationFrame: true },
    );
    return () => {
      active = false;
      cleanup();
    };
  }, [anchor, selectedIndex]);
  return ref;
}
