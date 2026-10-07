/** Controlled BeUI context menu: point clamp, enabled navigation and typeahead. */
import { type ComponentProps, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { MenuItem, MenuSurface } from '../menu';

export function ContextMenu({
  open,
  point,
  onOpenChange,
  returnFocusRef,
  children,
  className,
  'aria-label': label,
}: {
  open: boolean;
  point: { x: number; y: number } | null;
  onOpenChange: (open: boolean) => void;
  returnFocusRef: RefObject<HTMLElement | null>;
  children: ReactNode;
  className?: string;
  'aria-label': string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const typeahead = useRef({ text: '', time: 0 });
  useLayoutEffect(() => {
    const menu = root.current;
    if (!open || !point || !menu) return;
    const bounds = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(point.x, innerWidth - bounds.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(point.y, innerHeight - bounds.height - 8))}px`;
    if (!menu.contains(document.activeElement))
      menu.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
  }, [open, point?.x, point?.y, children]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onOpenChange(false);
    };
    const resize = () => onOpenChange(false);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', resize);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', resize);
    };
  }, [open, onOpenChange]);
  if (!open || !point) return null;
  return createPortal(
    <MenuSurface
      ref={root}
      aria-label={label}
      className={className}
      style={{ position: 'fixed', left: point.x, top: point.y, maxHeight: 'calc(100dvh - 1rem)' }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onOpenChange(false);
          returnFocusRef.current?.focus({ preventScroll: true });
          return;
        }
        if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
        const now = Date.now();
        typeahead.current.text =
          (now - typeahead.current.time < 500 ? typeahead.current.text : '') + event.key.toLocaleLowerCase();
        typeahead.current.time = now;
        const items = Array.from(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? []);
        items.find(item => item.textContent?.trim().toLocaleLowerCase().startsWith(typeahead.current.text))?.focus();
      }}
    >
      {children}
    </MenuSurface>,
    document.body,
  );
}
export function ContextMenuItem({ onPointerMove, ...props }: ComponentProps<typeof MenuItem>) {
  return (
    <MenuItem
      {...props}
      tabIndex={-1}
      onPointerMove={event => {
        onPointerMove?.(event);
        if (event.pointerType !== 'touch' && !event.currentTarget.disabled) event.currentTarget.focus();
      }}
    />
  );
}
