import { useLayoutEffect, useRef } from 'react';

/** Follows Radix selection, including keyboard and externally controlled changes. */
export function SelectionIndicator() {
  const indicator = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const mark = indicator.current;
    if (!mark?.parentElement) return;
    const list = mark.parentElement;

    const position = () => {
      const item = list.querySelector<HTMLElement>(':scope > [data-state="active"], :scope > [data-state="on"]');
      if (!item?.offsetWidth) {
        mark.hidden = true;
        return;
      }
      const underline = list.dataset.variant === 'underline';
      const height = underline ? 2 : item.offsetHeight;
      mark.style.width = item.offsetWidth + 'px';
      mark.style.height = height + 'px';
      mark.style.transform = `translate(${item.offsetLeft}px, ${item.offsetTop + item.offsetHeight - height}px)`;
      mark.hidden = false;
    };

    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(position);
    const watchSizes = () => {
      resize?.disconnect();
      resize?.observe(list);
      for (const child of list.children) if (child !== mark) resize?.observe(child);
      position();
    };
    watchSizes();
    const observer = new MutationObserver(changes => {
      if (changes.some(change => change.type === 'childList')) watchSizes();
      else position();
    });
    observer.observe(list, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-state', 'data-variant'],
      childList: true,
    });
    return () => {
      observer.disconnect();
      resize?.disconnect();
    };
  }, []);
  return <span aria-hidden="true" hidden ref={indicator} data-slot="selection-indicator" />;
}
