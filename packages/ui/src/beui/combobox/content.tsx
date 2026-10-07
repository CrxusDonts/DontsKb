/** BeUI content adapted to Floating UI collision and modal-owned portals. */
import { autoUpdate, computePosition, flip, offset, shift, size } from '@floating-ui/dom';
import { type ReactNode, useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useComboboxContext } from './context';

export function ComboboxContent({ children }: { children: ReactNode }) {
  const context = useComboboxContext('ComboboxContent');
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setTarget(context.triggerRef.current?.closest<HTMLElement>('dialog, [role="dialog"]') ?? document.body);
  }, [context.open, context.triggerRef]);
  useLayoutEffect(() => {
    const trigger = context.triggerRef.current;
    const content = context.contentRef.current;
    if (!context.open || !trigger || !content) return;
    let active = true;
    const cleanup = autoUpdate(trigger, content, () => {
      void computePosition(trigger, content, {
        strategy: 'fixed',
        middleware: [
          offset(6),
          flip({ padding: 8 }),
          shift({ padding: 8 }),
          size({
            padding: 8,
            apply: ({ availableHeight, rects }) => {
              content.style.maxHeight = `${Math.max(0, availableHeight)}px`;
              content.style.width = `${Math.max(180, rects.reference.width)}px`;
            },
          }),
        ],
      }).then(({ x, y }) => {
        if (active) Object.assign(content.style, { left: `${x}px`, top: `${y}px`, visibility: 'visible' });
      });
    });
    return () => {
      active = false;
      cleanup();
    };
  }, [context.open, context.contentRef, context.triggerRef, target]);
  return target
    ? createPortal(
        <div
          ref={context.contentRef}
          hidden={!context.open}
          className="z-[120] max-w-[calc(100vw-1rem)] overflow-auto rounded-xl border border-solid border-subtle bg-raised text-foreground shadow-[var(--shadow-float)]"
          style={{ position: 'fixed', visibility: context.open ? 'hidden' : undefined }}
        >
          {children}
        </div>,
        target,
      )
    : null;
}
