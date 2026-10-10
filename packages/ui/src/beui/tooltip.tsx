/** Adapted from beui.dev/r/tooltip (MIT); native trigger and Floating UI adapters. */
import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';
import {
  type ComponentProps,
  cloneElement,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { twMerge } from 'tailwind-merge';

export function TooltipSurface({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      {...props}
      role="tooltip"
      className={twMerge(
        'z-[100] max-w-[min(22rem,calc(100vw-1rem))] max-h-[calc(100dvh-1rem)] overflow-auto rounded-lg border border-solid surface-glass px-3 py-2 text-xs leading-6 text-foreground',
        className,
      )}
    />
  );
}
export function Tooltip({
  children,
  content,
  disabled = false,
  open: controlled,
  onOpenChange,
  delay = 120,
  externalAnchorRef,
  className,
  shouldOpen,
}: {
  children: ReactElement;
  content: ReactNode;
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  delay?: number;
  externalAnchorRef?: RefObject<HTMLElement | null>;
  className?: string;
  shouldOpen?: () => boolean;
}) {
  const [internal, setInternal] = useState(false);
  const open = !disabled && (controlled ?? internal);
  const id = useId();
  const ownAnchor = useRef<HTMLElement | null>(null);
  const anchor = externalAnchorRef ?? ownAnchor;
  const floating = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const canOpen = useRef(shouldOpen);
  canOpen.current = shouldOpen;
  const setOpen = useCallback(
    (value: boolean) => {
      if (controlled === undefined) setInternal(value);
      onOpenChange?.(value);
    },
    [controlled, onOpenChange],
  );
  const hide = useCallback(() => {
    clearTimeout(timer.current);
    setOpen(false);
  }, [setOpen]);
  const leave = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(hide, 100);
  }, [hide]);
  useEffect(() => {
    const node = anchor.current;
    if (!node || disabled) return;
    const show = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        if (!canOpen.current || canOpen.current()) setOpen(true);
      }, delay);
    };
    const enter = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') show();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) {
        hide();
        if (open) {
          event.preventDefault();
          event.stopPropagation();
        }
      }
    };
    node.addEventListener('pointerenter', enter);
    node.addEventListener('pointerleave', leave);
    node.addEventListener('focusin', show);
    node.addEventListener('focusout', hide);
    node.addEventListener('click', hide);
    node.addEventListener('keydown', key);
    return () => {
      clearTimeout(timer.current);
      node.removeEventListener('pointerenter', enter);
      node.removeEventListener('pointerleave', leave);
      node.removeEventListener('focusin', show);
      node.removeEventListener('focusout', hide);
      node.removeEventListener('click', hide);
      node.removeEventListener('keydown', key);
    };
  }, [anchor, disabled, delay, hide, leave, open, setOpen]);
  useLayoutEffect(() => {
    const trigger = anchor.current;
    const tooltip = floating.current;
    if (!open || !trigger || !tooltip) return;
    let active = true;
    const cleanup = autoUpdate(trigger, tooltip, () => {
      void computePosition(trigger, tooltip, {
        strategy: 'fixed',
        placement: 'right',
        middleware: [offset(8), flip({ padding: 8 }), shift({ padding: 8, crossAxis: true })],
      }).then(({ x, y }) => {
        if (active) Object.assign(tooltip.style, { left: `${x}px`, top: `${y}px`, visibility: 'visible' });
      });
    });
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        hide();
      }
    };
    const scroll = (event: Event) => {
      if (!(event.target instanceof Node) || !tooltip.contains(event.target)) hide();
    };
    window.addEventListener('keydown', key, true);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', hide);
    return () => {
      active = false;
      cleanup();
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', hide);
    };
  }, [anchor, hide, open]);
  const props = children.props as { ref?: Ref<HTMLElement>; 'aria-describedby'?: string };
  return (
    <>
      {cloneElement(children as ReactElement<Record<string, unknown>>, {
        ref: (node: HTMLElement | null) => {
          ownAnchor.current = node;
          if (typeof props.ref === 'function') props.ref(node);
          else if (props.ref) props.ref.current = node;
        },
        'aria-describedby': [props['aria-describedby'], open ? id : undefined].filter(Boolean).join(' ') || undefined,
      })}
      {open
        ? createPortal(
            <TooltipSurface
              ref={floating}
              id={id}
              className={className}
              style={{ position: 'fixed', visibility: 'hidden' }}
              onPointerEnter={() => clearTimeout(timer.current)}
              onPointerLeave={leave}
            >
              {content}
            </TooltipSurface>,
            anchor.current?.closest('dialog, [role="dialog"]') ?? document.body,
          )
        : null}
    </>
  );
}
