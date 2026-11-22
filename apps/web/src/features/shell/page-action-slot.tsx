import { createContext, type ReactNode, useContext } from 'react';
import { createPortal } from 'react-dom';

export const documentPageMenuItemClass =
  'h-8 w-full justify-start gap-2 rounded-kb-menu-item px-2 text-left text-[13px] font-normal text-kb-fg hover:bg-kb-hover';

export const PageActionSlotContext = createContext<{
  container: HTMLElement | null;
  destructiveContainer?: HTMLElement | null;
  onAction: () => void;
  returnFocus: () => void;
} | null>(null);

/** Keep action controllers and recovery guards mounted; only their triggers move into the menu. */
export function PageActionTrigger({ children, destructive = false }: { children: ReactNode; destructive?: boolean }) {
  const slot = useContext(PageActionSlotContext);
  if (!slot) return children;
  const container = destructive ? slot.destructiveContainer : slot.container;
  return container
    ? createPortal(
        <div className="contents" onClick={slot.onAction}>
          {children}
        </div>,
        container,
      )
    : null;
}
