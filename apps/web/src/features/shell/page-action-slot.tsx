import { createContext, type ReactNode, useContext } from 'react';
import { createPortal } from 'react-dom';

export const PageActionSlotContext = createContext<{
  container: HTMLElement | null;
  onAction: () => void;
  returnFocus: () => void;
} | null>(null);

/** Keep action controllers and recovery guards mounted; only their triggers move into the menu. */
export function PageActionTrigger({ children }: { children: ReactNode }) {
  const slot = useContext(PageActionSlotContext);
  if (!slot) return children;
  return slot.container
    ? createPortal(
        <div className="contents" onClick={slot.onAction}>
          {children}
        </div>,
        slot.container,
      )
    : null;
}
