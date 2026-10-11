import { autoUpdate, computePosition, flip, offset, shift, size } from '@floating-ui/dom';
import { DotsThreeIcon } from '@phosphor-icons/react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../../ui/button';
import { MenuSurface } from '../../ui/menu';

/** Secondary block actions share the existing BeUI menu and viewport positioning. */
export function BlockOptionsMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = () => {
    trigger.current?.focus();
    setOpen(false);
  };
  useEffect(() => {
    const anchor = trigger.current;
    const floating = panel.current;
    if (!open || !anchor || !floating) return;
    let active = true;
    let focused = false;
    const boundary = anchor.closest<HTMLElement>('.workspace-main');
    const limits = { padding: 8, ...(boundary ? { boundary } : {}) };
    const cleanup = autoUpdate(anchor, floating, () => {
      void computePosition(anchor, floating, {
        placement: 'bottom-end',
        strategy: 'fixed',
        middleware: [
          offset(4),
          flip(limits),
          shift(limits),
          size({
            ...limits,
            apply({ availableHeight, elements }) {
              elements.floating.style.maxHeight = `${Math.max(0, availableHeight)}px`;
            },
          }),
        ],
      }).then(({ x, y }) => {
        if (!active) return;
        Object.assign(floating.style, { left: `${x}px`, top: `${y}px`, visibility: 'visible' });
        if (!focused) {
          focused = true;
          floating.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
        }
      });
    });
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !anchor.contains(event.target) && !floating.contains(event.target))
        setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => {
      active = false;
      cleanup();
      document.removeEventListener('pointerdown', outside);
    };
  }, [open]);
  return (
    <>
      <Button
        ref={trigger}
        variant="ghost"
        size="icon"
        className="block-options-trigger size-7 p-0 pointer-coarse:size-11"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        contentEditable={false}
        onMouseDown={event => {
          // Preserve the editor selection instead of focusing a hidden contentDOM.
          event.preventDefault();
          event.stopPropagation();
        }}
        onClick={() => setOpen(value => !value)}
      >
        <DotsThreeIcon size={18} aria-hidden="true" />
      </Button>
      {open &&
        createPortal(
          <MenuSurface
            ref={panel}
            aria-label={label}
            style={{ position: 'fixed', visibility: 'hidden' }}
            onKeyDown={event => {
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                close();
              }
            }}
            onClickCapture={event => {
              if (event.target instanceof Element && event.target.closest('[role="menuitem"]:not(:disabled)'))
                trigger.current?.focus();
            }}
            onClick={event => {
              if (event.target instanceof Element && event.target.closest('[role="menuitem"]:not(:disabled)'))
                setOpen(false);
            }}
          >
            {children}
          </MenuSurface>,
          trigger.current?.closest('dialog') ?? document.body,
        )}
    </>
  );
}
