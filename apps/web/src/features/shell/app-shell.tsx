import { IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Sheet, SheetContent, SheetTitle } from '@dontskb/ui/kit/sheet';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Menu, PanelLeft } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { ShellLayout, ShellLayoutAction } from './shell-layout-state';

export interface AppShellProps {
  sidebar: ReactNode;
  topBar?: ReactNode;
  children: ReactNode;
  rightPanel?: ReactNode;
  rightPanelLabel?: string;
  onCloseRightPanel?: () => void;
  layout: ShellLayout;
  dispatch: (action: ShellLayoutAction) => void;
  mobileNav?: ReactNode;
  navigationDisabled?: boolean;
  overlays?: ReactNode;
}

function useShellBreakpoints() {
  const [queries] = useState(() => ({
    desktop: globalThis.matchMedia?.('(min-width: 768px)'),
    wide: globalThis.matchMedia?.('(min-width: 1180px)'),
  }));
  const [size, setSize] = useState(() => ({
    desktop: queries.desktop?.matches ?? true,
    wide: queries.wide?.matches ?? true,
  }));
  useEffect(() => {
    const update = () => setSize({ desktop: queries.desktop?.matches ?? true, wide: queries.wide?.matches ?? true });
    update();
    queries.desktop?.addEventListener('change', update);
    queries.wide?.addEventListener('change', update);
    return () => {
      queries.desktop?.removeEventListener('change', update);
      queries.wide?.removeEventListener('change', update);
    };
  }, [queries]);
  return size;
}

const widthTransition =
  'transition-[width,margin] duration-(--kb-dur-panel) ease-(--kb-ease-out) motion-reduce:transition-none';
const sheetTransition =
  'data-[state=open]:animate-[kb-shell-panel-in_var(--kb-dur-panel)_var(--kb-ease-out)] data-[state=closed]:animate-[kb-shell-panel-out_var(--kb-dur-panel)_var(--kb-ease-out)] motion-reduce:animate-none';

export function AppShell({
  sidebar,
  topBar,
  children,
  rightPanel,
  rightPanelLabel = '右侧面板',
  onCloseRightPanel,
  layout,
  dispatch,
  mobileNav,
  navigationDisabled = false,
  overlays,
}: AppShellProps) {
  const { desktop, wide } = useShellBreakpoints();
  const panelOpen = layout.rightPanel !== null && rightPanel != null;
  const drawerOpen = !desktop && layout.mobileDrawerOpen;
  const panelModal = !wide && panelOpen && !drawerOpen;
  const drawerTrigger = useRef<HTMLElement | null>(null);
  const panelTrigger = useRef<HTMLElement | null>(null);
  const rememberFocus = (target: typeof panelTrigger) => {
    target.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  };
  const restoreFocus = (event: Event, target: typeof panelTrigger) => {
    event.preventDefault();
    if (target.current?.isConnected) target.current.focus();
  };
  const sidebarButton = !desktop ? (
    <Tooltip content="打开侧栏">
      <IconButton
        label="打开侧栏"
        icon={<Menu aria-hidden="true" />}
        disabled={navigationDisabled}
        onClick={() => dispatch({ type: 'setDrawer', open: true })}
      />
    </Tooltip>
  ) : layout.sidebarCollapsed ? (
    <Tooltip content="展开侧栏" shortcut="⌘\\">
      <IconButton
        label="展开侧栏"
        icon={<PanelLeft aria-hidden="true" />}
        onClick={() => dispatch({ type: 'toggleSidebar' })}
      />
    </Tooltip>
  ) : null;

  return (
    <TooltipProvider>
      <style>{`
        @keyframes kb-shell-panel-in { from { transform: translateX(var(--kb-shell-offset)); } to { transform: translateX(0); } }
        @keyframes kb-shell-panel-out { from { transform: translateX(0); } to { transform: translateX(var(--kb-shell-offset)); } }
      `}</style>
      <div
        className={cn(
          'bg-kb-shell flex h-dvh box-border overflow-hidden font-kb-ui text-[13px] text-kb-fg',
          desktop ? 'gap-2 p-2' : 'p-0',
        )}
        inert={drawerOpen || panelModal}
      >
        {desktop && (
          <div
            className={cn(
              'shrink-0 overflow-hidden',
              widthTransition,
              layout.sidebarCollapsed ? '-mr-2 w-0' : 'w-[232px]',
            )}
            inert={layout.sidebarCollapsed || navigationDisabled}
            aria-hidden={layout.sidebarCollapsed || undefined}
          >
            <div className="flex h-full w-[232px] min-h-0 flex-col">{sidebar}</div>
          </div>
        )}
        <div
          className={cn(
            'workspace-main bg-kb-surface flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
            desktop ? 'rounded-kb-surface shadow-kb-surface' : 'rounded-none',
            !desktop && mobileNav != null && 'pb-[calc(58px+env(safe-area-inset-bottom))]',
          )}
        >
          <div className={cn('flex min-w-0 shrink-0 items-center', !desktop && 'bg-kb-shell')}>
            {sidebarButton && <div className="shrink-0 pl-2">{sidebarButton}</div>}
            <div className="min-w-0 flex-1">{topBar}</div>
          </div>
          <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">{children}</main>
        </div>
        {wide && (
          <aside
            role="complementary"
            aria-label={rightPanelLabel}
            aria-hidden={!panelOpen || undefined}
            inert={!panelOpen}
            className={cn(
              'bg-kb-surface rounded-kb-surface shadow-kb-surface shrink-0 overflow-hidden',
              widthTransition,
              panelOpen ? 'w-[340px]' : '-ml-2 w-0',
            )}
          >
            <div className="flex h-full w-[340px] min-h-0 flex-col">{panelOpen && rightPanel}</div>
          </aside>
        )}
        {!desktop && mobileNav != null && (
          <div
            data-slot="mobile-nav"
            inert={navigationDisabled}
            className="fixed inset-x-0 bottom-0 z-20 box-border flex h-[calc(58px+env(safe-area-inset-bottom))] items-center border-t border-kb-line bg-kb-surface pb-[env(safe-area-inset-bottom)]"
          >
            {mobileNav}
          </div>
        )}
      </div>
      {!drawerOpen && !panelModal && overlays}
      {!desktop && (
        <Sheet open={drawerOpen} onOpenChange={open => dispatch({ type: 'setDrawer', open })}>
          <SheetContent
            side="left"
            aria-describedby={undefined}
            className={cn('gap-0 p-2 [--kb-shell-offset:-100%]', sheetTransition)}
            onOpenAutoFocus={event => {
              rememberFocus(drawerTrigger);
              event.preventDefault();
              (event.target as HTMLElement).querySelector<HTMLElement>('button[aria-label="关闭"]')?.focus();
            }}
            onEscapeKeyDown={event => {
              if (
                event.isComposing ||
                event.keyCode === 229 ||
                (event.target instanceof Element &&
                  event.target.closest('[role="dialog"], dialog')?.getAttribute('data-slot') !== 'sheet-content')
              )
                event.preventDefault();
            }}
            onCloseAutoFocus={event => restoreFocus(event, drawerTrigger)}
          >
            <SheetTitle className="sr-only">侧栏导航</SheetTitle>
            <div inert={navigationDisabled} className="flex min-h-0 flex-1 flex-col pt-10">
              {sidebar}
            </div>
            {drawerOpen && overlays}
          </SheetContent>
        </Sheet>
      )}
      {!wide && (
        <Sheet
          open={panelModal}
          onOpenChange={open => {
            if (!open) onCloseRightPanel?.();
          }}
        >
          <SheetContent
            side="right"
            aria-describedby={undefined}
            className={cn('w-[min(92vw,340px)] gap-0 p-0 [--kb-shell-offset:100%]', sheetTransition)}
            onOpenAutoFocus={() => rememberFocus(panelTrigger)}
            onEscapeKeyDown={event => {
              if (
                event.isComposing ||
                event.keyCode === 229 ||
                (event.target instanceof Element &&
                  event.target.closest('[role="dialog"], dialog')?.getAttribute('data-slot') !== 'sheet-content')
              )
                event.preventDefault();
            }}
            onCloseAutoFocus={event => restoreFocus(event, panelTrigger)}
          >
            <SheetTitle className="sr-only">{rightPanelLabel}</SheetTitle>
            <div role="complementary" aria-label={rightPanelLabel} className="flex min-h-0 flex-1 flex-col">
              {rightPanel}
            </div>
            {panelModal && overlays}
          </SheetContent>
        </Sheet>
      )}
    </TooltipProvider>
  );
}
