import { Sheet, SheetContent, SheetTitle } from '../cuelark/sheet';
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { isImeComposing } from '@dontskb/editor/browser/ime';

export interface ExternalReviewHost {
  target: HTMLElement | null;
  onOpen?: ((proposalId: string) => void) | undefined;
  onClose?: (() => void) | undefined;
  requestOpenId?: string | null | undefined;
  requestOpenSeq?: number | undefined;
}

interface ReviewContextValue {
  selected: string | null;
  open: (id: string, opener?: HTMLElement) => void;
  close: (restoreFocus?: boolean) => void;
  target: HTMLElement | null;
  isExternal: boolean;
  session: number;
  closeIfCurrent: (id: string, session: number) => boolean;
}
const ReviewContext = createContext<ReviewContextValue | null>(null);
export const useReviewHost = () => useContext(ReviewContext);

export function ReviewHost({
  children,
  embedded = false,
  scope,
  externalHost,
}: {
  children: ReactNode;
  embedded?: boolean | undefined;
  scope?: string | undefined;
  externalHost?: ExternalReviewHost | undefined;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [session, setSession] = useState(0);
  const active = useRef<{ id: string | null; session: number }>({ id: null, session: 0 });
  const [internalTarget, setInternalTarget] = useState<HTMLElement | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const externalRef = useRef(externalHost);
  externalRef.current = externalHost;

  const usesExternal = externalHost !== undefined;
  const target = usesExternal ? externalHost.target : internalTarget;

  const open = (id: string, opener?: HTMLElement) => {
    trigger.current = opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const next = active.current.session + 1;
    active.current = { id, session: next };
    setSession(next);
    setSelected(id);
    externalRef.current?.onOpen?.(id);
  };
  const close = (restoreFocus = true) => {
    active.current = { id: null, session: active.current.session };
    setSelected(null);
    externalRef.current?.onClose?.();
    if (restoreFocus) requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  };
  const closeIfCurrent = (id: string, expected: number) => {
    if (active.current.id !== id || active.current.session !== expected) return false;
    close();
    return true;
  };

  useEffect(() => {
    const wasOpen = active.current.id !== null;
    active.current = { id: null, session: active.current.session + 1 };
    setSelected(null);
    if (wasOpen) externalRef.current?.onClose?.();
  }, [scope]);

  // Allow WorkspacePane to programmatically open or close a proposal review.
  const handledExternalSeq = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!usesExternal || externalHost?.requestOpenSeq === undefined) return;
    if (handledExternalSeq.current === externalHost.requestOpenSeq) return;
    handledExternalSeq.current = externalHost.requestOpenSeq;
    if (externalHost.requestOpenId) {
      trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const next = active.current.session + 1;
      active.current = { id: externalHost.requestOpenId, session: next };
      setSession(next);
      setSelected(externalHost.requestOpenId);
    } else if (active.current.id !== null) {
      active.current = { id: null, session: active.current.session };
      setSelected(null);
    }
  }, [usesExternal, externalHost?.requestOpenId, externalHost?.requestOpenSeq]);

  useEffect(() => {
    if ((!embedded && !usesExternal) || !selected) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (isImeComposing(event)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (
        document.querySelector(
          '[data-state="open"][data-slot="dialog-content"], [data-state="open"][data-slot="dropdown-menu-content"], [data-state="open"][data-slot="popover-content"]',
        )
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      active.current = { id: null, session: active.current.session };
      setSelected(null);
      externalRef.current?.onClose?.();
      requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [embedded, usesExternal, selected]);

  return (
    <ReviewContext.Provider
      value={{ selected, open, close, closeIfCurrent, session, target, isExternal: usesExternal }}
    >
      <div className={embedded && selected ? 'hidden' : 'flex min-h-0 min-w-0 flex-1 flex-col'}>{children}</div>
      {usesExternal ? null : embedded ? (
        <div ref={setInternalTarget} className={selected ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'} />
      ) : (
        <Sheet
          open={!!selected}
          onOpenChange={isOpen => {
            if (!isOpen) close();
          }}
        >
          <SheetContent
            side="right"
            showClose={false}
            aria-describedby={undefined}
            className="w-full max-w-none gap-0 p-0 sm:w-[min(760px,90vw)]"
          >
            <SheetTitle className="sr-only">审阅文章</SheetTitle>
            <div ref={setInternalTarget} className="flex min-h-0 flex-1 flex-col" />
          </SheetContent>
        </Sheet>
      )}
    </ReviewContext.Provider>
  );
}
