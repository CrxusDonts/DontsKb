import { Sheet, SheetContent, SheetTitle } from '@dontskb/ui/kit/sheet';
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { isImeComposing } from '../../../ui/ime';

interface ReviewContextValue {
  selected: string | null;
  open: (id: string) => void;
  close: (restoreFocus?: boolean) => void;
  target: HTMLElement | null;
  session: number;
  closeIfCurrent: (id: string, session: number) => boolean;
}
const ReviewContext = createContext<ReviewContextValue | null>(null);
export const useReviewHost = () => useContext(ReviewContext);

export function ReviewHost({
  children,
  embedded = false,
  scope,
}: {
  children: ReactNode;
  embedded?: boolean | undefined;
  scope?: string | undefined;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [session, setSession] = useState(0);
  const active = useRef<{ id: string | null; session: number }>({ id: null, session: 0 });
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const open = (id: string) => {
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const next = active.current.session + 1;
    active.current = { id, session: next };
    setSession(next);
    setSelected(id);
  };
  const close = (restoreFocus = true) => {
    active.current = { id: null, session: active.current.session };
    setSelected(null);
    if (restoreFocus) requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  };
  const closeIfCurrent = (id: string, expected: number) => {
    if (active.current.id !== id || active.current.session !== expected) return false;
    close();
    return true;
  };
  useEffect(() => {
    active.current = { id: null, session: active.current.session + 1 };
    setSelected(null);
  }, [scope]);
  useEffect(() => {
    if (!embedded || !selected) return;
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
      requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [embedded, selected]);
  return (
    <ReviewContext.Provider value={{ selected, open, close, closeIfCurrent, session, target }}>
      <div className={embedded && selected ? 'hidden' : 'flex min-h-0 min-w-0 flex-1 flex-col'}>{children}</div>
      {embedded ? (
        <div ref={setTarget} className={selected ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'} />
      ) : (
        <Sheet
          open={!!selected}
          onOpenChange={open => {
            if (!open) close();
          }}
        >
          <SheetContent
            side="right"
            aria-describedby={undefined}
            className="w-full max-w-none gap-0 p-0 sm:w-[min(760px,90vw)] [&>button]:hidden"
          >
            <SheetTitle className="sr-only">审阅文章</SheetTitle>
            <div ref={setTarget} className="flex min-h-0 flex-1 flex-col" />
          </SheetContent>
        </Sheet>
      )}
    </ReviewContext.Provider>
  );
}
