/** BeUI center-morph-modal surface adapted to the native top layer; no unfolding. */
import { useLayoutEffect, useRef, type ComponentProps } from 'react';
import { twMerge } from 'tailwind-merge';
import './dialog.css';

export const dialogClassName =
  'ui-dialog m-auto box-border max-h-[calc(100dvh-2rem)] w-[min(36rem,calc(100vw-2rem))] overflow-auto rounded-2xl border border-solid border-subtle bg-raised p-6 font-ui text-foreground shadow-[var(--shadow-overlay)] backdrop:bg-[var(--overlay-scrim)]';

/** For feature-owned native lifecycles (draft protection, media, editors). */
export function DialogFrame({ className, ...props }: ComponentProps<'dialog'>) {
  return <dialog {...props} className={twMerge(dialogClassName, className)} />;
}

export function Dialog({
  open,
  onOpenChange,
  onCancel,
  onKeyDown,
  ...props
}: ComponentProps<'dialog'> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const node = useRef<HTMLDialogElement>(null);
  const composing = useRef(false);
  useLayoutEffect(() => {
    const dialog = node.current;
    if (!open || !dialog) return;
    const previous = document.activeElement;
    if (!dialog.open) dialog.showModal();
    (
      dialog.querySelector<HTMLElement>(
        '[autofocus], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]',
      ) ?? dialog
    ).focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
      // React restores pre-commit focus during mutation; restore after that phase.
      queueMicrotask(() => {
        if (!dialog.open && previous instanceof HTMLElement && previous.isConnected)
          previous.focus({ preventScroll: true });
      });
    };
  }, [open]);
  return (
    <DialogFrame
      {...props}
      ref={node}
      onCancel={event => {
        event.preventDefault();
        onCancel?.(event);
        if (!composing.current) onOpenChange(false);
      }}
      onKeyDown={event => {
        composing.current = event.nativeEvent.isComposing;
        onKeyDown?.(event);
      }}
    />
  );
}

/** In-place modal surface for features whose existing controller owns focus/close. */
export function DialogSurface({ className, ...props }: ComponentProps<'section'>) {
  return (
    <section
      {...props}
      role="dialog"
      aria-modal="true"
      className={twMerge(
        'ui-dialog-surface box-border max-h-[88dvh] overflow-y-auto rounded-2xl border border-solid border-subtle bg-raised p-6 font-ui text-foreground shadow-[var(--shadow-overlay)]',
        className,
      )}
    />
  );
}
