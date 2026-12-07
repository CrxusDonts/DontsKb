import { createContext, type ReactNode, useContext } from 'react';
import { createPortal } from 'react-dom';

export const documentPageMenuItemClass =
  'h-8 w-full justify-start gap-2 rounded-kb-ribbon px-2 text-left text-[13px] font-normal text-kb-fg hover:bg-kb-hover';

export const PageActionSlotContext = createContext<{
  container: HTMLElement | null;
  destructiveContainer?: HTMLElement | null;
  topBarContainer?: HTMLElement | null;
  onAction: () => void;
  returnFocus: () => void;
} | null>(null);

/** Keep action controllers and recovery guards mounted; only their triggers move into the menu or top bar. */
export function PageActionTrigger({
  children,
  destructive = false,
  slot = destructive ? 'destructive' : 'menu',
}: {
  children: ReactNode;
  destructive?: boolean;
  slot?: 'menu' | 'destructive' | 'topBar';
}) {
  const ctx = useContext(PageActionSlotContext);
  if (!ctx) return children;
  if (slot === 'topBar') {
    return ctx.topBarContainer ? createPortal(children, ctx.topBarContainer) : null;
  }
  const container = slot === 'destructive' ? ctx.destructiveContainer : ctx.container;
  return container
    ? createPortal(
        <div className="contents" onClick={ctx.onAction}>
          {children}
        </div>,
        container,
      )
    : null;
}
