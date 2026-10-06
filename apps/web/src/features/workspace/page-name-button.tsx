import { TooltipSurface } from '../../ui/tooltip';
import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';
import { FileTextIcon } from '@phosphor-icons/react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export function PageNameButton({
  title,
  path,
  current,
  onOpen,
}: {
  title: string;
  path?: string | undefined;
  depth: number;
  current: boolean;
  onOpen: () => void;
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tooltipId = useId();
  const cancelTimer = () => clearTimeout(timer.current);
  const close = () => {
    cancelTimer();
    setOpen(false);
  };
  const show = () => {
    cancelTimer();
    const label = labelRef.current;
    if (!label) return;
    const scroll = label.closest('.page-tree-scroll');
    const actions = label.closest('.sortable-page-row')?.querySelector('.page-row-actions');
    const bounds = label.getBoundingClientRect();
    setOpen(
      scroll !== null &&
        (bounds.left < scroll.getBoundingClientRect().left ||
          bounds.right > (actions?.getBoundingClientRect().left ?? scroll.getBoundingClientRect().right)),
    );
  };
  const leave = () => {
    cancelTimer();
    // Allow the pointer to cross the gap into the tooltip to read or select its text.
    timer.current = setTimeout(() => setOpen(false), 100);
  };

  useEffect(() => () => clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    if (!open || buttonRef.current === null || tooltipRef.current === null) return;
    const button = buttonRef.current;
    const row = button.parentElement ?? button;
    const tooltip = tooltipRef.current;
    let active = true;
    const cleanup = autoUpdate(row, tooltip, () => {
      void computePosition(row, tooltip, {
        strategy: 'fixed',
        placement: 'right',
        middleware: [offset(8), flip({ fallbackPlacements: ['bottom', 'top'], padding: 8 }), shift({ padding: 8 })],
      }).then(({ x, y }) => {
        if (active) Object.assign(tooltip.style, { left: `${x}px`, top: `${y}px`, visibility: 'visible' });
      });
    });
    const dismiss = () => {
      clearTimeout(timer.current);
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    };
    const onScroll = (event: Event) => {
      if (!(event.target instanceof Node) || !tooltip.contains(event.target)) dismiss();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', dismiss);
    return () => {
      active = false;
      cleanup();
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [open, title]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="page-link flex min-w-max min-h-9 flex-1 items-center gap-2 rounded-md border-0 bg-transparent px-1 text-left text-[0.8125rem] text-foreground cursor-pointer aria-[current=page]:font-medium [@media(pointer:coarse)]:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-subtle aria-[current=page]:[&_svg]:text-accent [&_span]:whitespace-nowrap"
        aria-current={current ? 'page' : undefined}
        aria-describedby={open ? tooltipId : undefined}
        onPointerEnter={event => {
          if (event.pointerType === 'touch') return;
          cancelTimer();
          timer.current = setTimeout(show, 350);
        }}
        onPointerLeave={leave}
        onFocus={event => {
          if (event.currentTarget.matches(':focus-visible')) show();
        }}
        onBlur={close}
        onClick={() => {
          close();
          onOpen();
        }}
      >
        <FileTextIcon aria-hidden="true" size={16} />
        <span ref={labelRef}>{title}</span>
      </button>
      {open
        ? createPortal(
            <TooltipSurface
              ref={tooltipRef}
              id={tooltipId}
              role="tooltip"
              className="page-name-tooltip"
              style={{ position: 'fixed', visibility: 'hidden' }}
              onPointerEnter={cancelTimer}
              onPointerLeave={leave}
            >
              <strong>{title}</strong>
              {path ? <span>{path}</span> : null}
            </TooltipSurface>,
            document.body,
          )
        : null}
    </>
  );
}
