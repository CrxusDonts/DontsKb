import { isImeComposing } from '@dontskb/editor/browser/ime';
import { AtmosphereBackdrop, type AtmosphereVariant } from '@dontskb/ui/kit/atmosphere';
import { IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { usePrefersReducedMotion } from '@dontskb/ui/kit/motion';
import { Sheet, SheetContent, SheetTitle } from '@dontskb/ui/kit/sheet';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Menu, PanelLeft } from 'lucide-react';
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { InlineSidePanel } from '../../ui/inline-side-panel';
import { useContentArrival } from '../../ui/use-content-arrival';
import { useMediaQuery } from '../../ui/use-media-query';
import { ReadingFrame } from './reading-frame';
import {
  clampRightPanelWidth,
  DEFAULT_RIGHT_PANEL_WIDTH,
  MAX_RIGHT_PANEL_WIDTH,
  MIN_RIGHT_PANEL_WIDTH,
  readInitialRightPanelWidth,
  rightPanelWidthKey,
  type ShellLayout,
  type ShellLayoutAction,
} from './shell-layout-state';

const ShellSidebarButtonContext = createContext<ReactNode>(null);
const ShellDrawerCloseContext = createContext<(() => void) | null>(null);

export function useShellSidebarButton(): ReactNode {
  return useContext(ShellSidebarButtonContext);
}

export function useShellDrawerClose(): (() => void) | null {
  return useContext(ShellDrawerCloseContext);
}

export interface AppShellProps {
  atmosphere?: AtmosphereVariant | undefined;
  sidebar: ReactNode;
  sidebarHandlesDrawerClose?: boolean | undefined;
  topBar?: ReactNode;
  inlineSidebarButton?: boolean | undefined;
  children: ReactNode;
  contentIdentity?: string | null;
  rightPanel?: ReactNode;
  rightPanelOpen?: boolean;
  keepRightPanelMounted?: boolean;
  rightPanelLabel?: string;
  rightPanelSize?: 'utility' | 'reading';
  onCloseRightPanel?: () => void;
  onMainScroll?: ((scrollTop: number) => void) | undefined;
  layout: ShellLayout;
  dispatch: (action: ShellLayoutAction) => void;
  mobileNav?: ReactNode;
  navigationDisabled?: boolean;
  overlays?: ReactNode;
}

function useShellBreakpoints() {
  const desktop = useMediaQuery('(min-width: 768px)', true);
  const wide = useMediaQuery('(min-width: 1180px)', true);
  const readingWide = useMediaQuery('(min-width: 1024px)', true);
  return { desktop, wide, readingWide };
}

export function AppShell({
  atmosphere = 'quiet',
  sidebar,
  sidebarHandlesDrawerClose = false,
  topBar,
  inlineSidebarButton = false,
  children,
  contentIdentity = null,
  rightPanel,
  rightPanelOpen,
  keepRightPanelMounted = false,
  rightPanelLabel = '右侧面板',
  rightPanelSize = 'utility',
  onCloseRightPanel,
  onMainScroll,
  layout,
  dispatch,
  mobileNav,
  navigationDisabled = false,
  overlays,
}: AppShellProps) {
  const { desktop, wide, readingWide } = useShellBreakpoints();
  const main = useContentArrival<HTMLElement>(contentIdentity);
  const readingPanel = rightPanelSize === 'reading';
  const inlinePanel = readingPanel ? readingWide : wide;
  const reducedMotion = usePrefersReducedMotion();
  const focusMode = Boolean(layout.focusMode);
  const sidebarCollapsed = layout.sidebarCollapsed || focusMode;
  const panelOpen = !focusMode && (rightPanelOpen ?? layout.rightPanel !== null) && rightPanel != null;
  const drawerOpen = !desktop && !focusMode && layout.mobileDrawerOpen;
  const panelModal = !inlinePanel && panelOpen && !drawerOpen;
  const [rightPanelWidth, setRightPanelWidth] = useState(() => readInitialRightPanelWidth());
  const panelWidth = readingPanel ? 'clamp(420px, 40vw, 640px)' : rightPanelWidth;
  const [resizingPanel, setResizingPanel] = useState(false);
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const drawerTrigger = useRef<HTMLElement | null>(null);
  const panelTrigger = useRef<HTMLElement | null>(null);
  const persistRightPanelWidth = (width: number) => {
    try {
      if (width === DEFAULT_RIGHT_PANEL_WIDTH) window.localStorage.removeItem(rightPanelWidthKey);
      else window.localStorage.setItem(rightPanelWidthKey, String(width));
    } catch {
      // 存储受限时仍允许本次会话调整宽度。
    }
  };
  const updateRightPanelWidth = (width: number) => {
    const clamped = clampRightPanelWidth(width);
    setRightPanelWidth(clamped);
    persistRightPanelWidth(clamped);
  };
  const startRightPanelResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || readingPanel || !inlinePanel || !panelOpen) return;
    event.preventDefault();
    resizeCleanupRef.current?.();
    const startX = event.clientX;
    const startWidth = rightPanelWidth;
    setResizingPanel(true);
    const onMove = (moveEvent: PointerEvent) => {
      updateRightPanelWidth(startWidth + (startX - moveEvent.clientX));
    };
    const cleanup = () => {
      setResizingPanel(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      resizeCleanupRef.current = null;
    };
    resizeCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };
  useEffect(() => () => resizeCleanupRef.current?.(), []);
  const rememberFocus = (target: typeof panelTrigger) => {
    const active = document.activeElement;
    const visible = (selector: string) =>
      Array.from(document.querySelectorAll<HTMLElement>(selector)).find(node => node.getClientRects().length > 0) ??
      null;
    target.current =
      active instanceof HTMLElement && active !== document.body && active.isConnected
        ? active
        : target === panelTrigger
          ? visible('[aria-label="收起页面详情"], [aria-label="更多页面操作"]')
          : visible('[aria-label="打开侧栏"]');
  };
  const restoreFocus = (event: Event, target: typeof panelTrigger) => {
    event.preventDefault();
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      active.isConnected &&
      !active.closest('[data-slot="sheet-content"], [inert]') &&
      active !== target.current
    )
      return;
    if (target.current?.isConnected && target.current !== document.body) target.current.focus({ preventScroll: true });
    else if (target === panelTrigger)
      document.querySelector<HTMLElement>('[aria-label="更多页面操作"]')?.focus({ preventScroll: true });
  };
  const dismissSheet = (event: KeyboardEvent, dismiss: () => void) => {
    if (event.key !== 'Escape' || isImeComposing(event)) return;
    if (event.target instanceof Element && event.target.closest('[data-dragging="true"]')) return;
    if (
      !(event.target instanceof Element) ||
      event.target.closest('[role="dialog"], dialog, [role="menu"], [role="listbox"]')?.getAttribute('data-slot') !==
        'sheet-content'
    )
      return;
    // Tooltips must not consume the drawer's Escape; nested dialogs and menus keep their own boundary.
    event.preventDefault();
    event.stopPropagation();
    dismiss();
  };
  const guardSheetEscape = (event: globalThis.KeyboardEvent) => {
    if (isImeComposing(event) || (event.target instanceof Element && event.target.closest('[data-dragging="true"]'))) {
      event.preventDefault();
      return;
    }
    const nested = event.target instanceof Element ? event.target.closest('dialog[open]') : null;
    if (nested instanceof HTMLDialogElement) {
      // The outer Radix layer must not suppress a native dialog's cancel action.
      event.preventDefault();
      if (nested.dispatchEvent(new Event('cancel', { cancelable: true }))) nested.close();
      return;
    }
    if (
      event.target instanceof Element &&
      event.target.closest('[role="dialog"], dialog')?.getAttribute('data-slot') !== 'sheet-content'
    )
      event.preventDefault();
  };
  const sidebarButton = focusMode ? null : !desktop ? (
    <Tooltip content="打开侧栏">
      <IconButton
        label="打开侧栏"
        variant="glass"
        size="lg"
        className="size-11"
        icon={<Menu size={20} aria-hidden="true" />}
        disabled={navigationDisabled}
        onClick={() => dispatch({ type: 'setDrawer', open: true })}
      />
    </Tooltip>
  ) : sidebarCollapsed ? (
    <Tooltip content="展开侧栏" shortcut="⌘\\">
      <IconButton
        label="展开侧栏"
        variant="glass"
        size="lg"
        className="size-9 sm:size-10"
        icon={<PanelLeft size={18} aria-hidden="true" />}
        onClick={() => dispatch({ type: 'toggleSidebar' })}
      />
    </Tooltip>
  ) : null;

  return (
    <TooltipProvider>
      <div
        data-app-shell=""
        data-focus-mode={focusMode ? 'true' : undefined}
        className={cn(
          // Focusing a tree action must never scroll the shell toward the offscreen panel.
          'relative isolate flex h-dvh box-border overflow-clip bg-transparent font-kb-ui text-[13px] text-kb-ink [html[data-platform=mobile]_&]:h-[calc(100dvh-var(--mobile-safe-top,0px))]',
          resizingPanel && 'select-none cursor-col-resize',
        )}
        inert={drawerOpen || panelModal}
      >
        <AtmosphereBackdrop variant={atmosphere} fixed={false} />
        {desktop && (
          <div className={cn('relative z-1 my-3 ml-3 shrink-0', sidebarCollapsed ? '-mr-3 w-0' : 'w-[244px]')}>
            <div
              data-shell-layout-transition
              className={cn(
                'kb-glass-panel absolute inset-y-0 left-0 flex justify-end overflow-clip rounded-kb-panel',
                'motion-safe:transition-[width,opacity,visibility] motion-safe:duration-(--kb-dur-panel) motion-safe:ease-(--kb-ease-out)',
                sidebarCollapsed ? 'invisible w-0 opacity-0' : 'visible w-[244px] opacity-100',
              )}
              inert={sidebarCollapsed || navigationDisabled}
              aria-hidden={sidebarCollapsed || undefined}
            >
              <div className="flex h-full w-[244px] min-h-0 shrink-0 flex-col">{sidebar}</div>
            </div>
          </div>
        )}
        <ReadingFrame
          main={main}
          identity={contentIdentity}
          sidebar={desktop && !sidebarCollapsed}
          panel={inlinePanel && panelOpen ? panelWidth : 0}
          focusMode={focusMode}
          reducedMotion={reducedMotion}
          resizing={resizingPanel}
        >
          {((!inlineSidebarButton && sidebarButton) || topBar != null) && (
            <div
              data-shell-header-row=""
              className="flex min-w-0 shrink-0 items-center border-0 bg-transparent [&_[data-shell-top-bar]]:border-b-0 [&_[data-agent-header]]:border-b-0"
            >
              {!inlineSidebarButton && sidebarButton && <div className="shrink-0 pl-3 sm:pl-4">{sidebarButton}</div>}
              <div className="min-w-0 flex-1">{topBar}</div>
            </div>
          )}
          <ShellSidebarButtonContext.Provider value={inlineSidebarButton ? sidebarButton : null}>
            <main
              ref={main}
              className={cn(
                'relative flex min-h-0 min-w-0 flex-1 flex-col overflow-auto bg-transparent',
                !desktop &&
                  mobileNav != null &&
                  !focusMode &&
                  'pb-[calc(100px+max(env(safe-area-inset-bottom,0px),var(--mobile-safe-bottom,0px)))] [html[data-keyboard=open]_&]:pb-0',
              )}
              onScroll={onMainScroll ? event => onMainScroll(event.currentTarget.scrollTop) : undefined}
            >
              {children}
            </main>
          </ShellSidebarButtonContext.Provider>
        </ReadingFrame>
        {inlinePanel && (
          <InlineSidePanel
            open={panelOpen}
            keepMounted={keepRightPanelMounted}
            width={panelWidth}
            resizing={resizingPanel}
            label={rightPanelLabel}
            className={cn('my-3 mr-3 rounded-kb-panel', panelOpen ? 'ml-1' : '-ml-3')}
          >
            {panelOpen && !readingPanel && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="调整右侧面板宽度"
                aria-valuemin={MIN_RIGHT_PANEL_WIDTH}
                aria-valuemax={MAX_RIGHT_PANEL_WIDTH}
                aria-valuenow={rightPanelWidth}
                tabIndex={0}
                title="拖拽调整宽度，双击重置默认宽度"
                onPointerDown={startRightPanelResize}
                onDoubleClick={() => updateRightPanelWidth(DEFAULT_RIGHT_PANEL_WIDTH)}
                onKeyDown={event => {
                  if (event.key === 'ArrowLeft') {
                    event.preventDefault();
                    updateRightPanelWidth(rightPanelWidth + 16);
                  } else if (event.key === 'ArrowRight') {
                    event.preventDefault();
                    updateRightPanelWidth(rightPanelWidth - 16);
                  } else if (event.key === 'Home') {
                    event.preventDefault();
                    updateRightPanelWidth(DEFAULT_RIGHT_PANEL_WIDTH);
                  }
                }}
                className="group absolute inset-y-0 left-0 z-10 flex w-2 cursor-col-resize items-center justify-start focus-visible:outline-hidden"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'h-full w-[2px] transition-colors duration-150',
                    resizingPanel
                      ? 'bg-kb-amber'
                      : 'bg-transparent group-hover:bg-kb-amber/45 group-focus-visible:bg-kb-amber',
                  )}
                />
              </div>
            )}
            <div className="flex h-full w-full min-w-0 min-h-0 flex-col">{rightPanel}</div>
          </InlineSidePanel>
        )}
        {!desktop && mobileNav != null && !focusMode && (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-x-0 bottom-0 z-10 h-[112px] bg-gradient-to-t from-kb-canvas/85 via-kb-canvas/35 to-transparent [html[data-keyboard=open]_&]:hidden"
            />
            <div
              data-slot="mobile-nav"
              inert={navigationDisabled}
              className="pointer-events-none fixed inset-x-0 bottom-0 z-20 box-border px-5 pb-[calc(18px+max(env(safe-area-inset-bottom,0px),var(--mobile-safe-bottom,0px)))] [html[data-keyboard=open]_&]:hidden"
            >
              {mobileNav}
            </div>
          </>
        )}
      </div>
      {!drawerOpen && !panelModal && overlays}
      {!desktop && (
        <Sheet open={drawerOpen} onOpenChange={open => dispatch({ type: 'setDrawer', open })}>
          {(!reducedMotion || drawerOpen) && (
            <SheetContent
              side="left"
              data-shell-sidebar-sheet=""
              showCloseButton={!sidebarHandlesDrawerClose}
              onKeyDownCapture={event => dismissSheet(event, () => dispatch({ type: 'setDrawer', open: false }))}
              aria-describedby={undefined}
              className="gap-0 p-0"
              onOpenAutoFocus={event => {
                rememberFocus(drawerTrigger);
                event.preventDefault();
                (event.target as HTMLElement)
                  .querySelector<HTMLElement>('button[aria-label="关闭"]')
                  ?.focus({ preventScroll: true });
              }}
              onEscapeKeyDown={guardSheetEscape}
              onCloseAutoFocus={event => restoreFocus(event, drawerTrigger)}
            >
              <SheetTitle className="sr-only">侧栏导航</SheetTitle>
              <ShellDrawerCloseContext.Provider value={() => dispatch({ type: 'setDrawer', open: false })}>
                <div
                  inert={navigationDisabled}
                  className={cn(
                    'flex min-h-0 flex-1 flex-col [@media(max-height:520px)]:flex-none',
                    sidebarHandlesDrawerClose ? 'pt-[env(safe-area-inset-top)]' : 'pt-9',
                  )}
                >
                  {sidebar}
                </div>
              </ShellDrawerCloseContext.Provider>
              {drawerOpen && overlays}
            </SheetContent>
          )}
        </Sheet>
      )}
      {!inlinePanel && (
        <Sheet
          open={panelModal}
          onOpenChange={open => {
            if (!open) onCloseRightPanel?.();
          }}
        >
          {(!reducedMotion || panelModal) && (
            <SheetContent
              side="right"
              data-shell-right-panel-sheet=""
              onKeyDownCapture={event => dismissSheet(event, () => onCloseRightPanel?.())}
              aria-describedby={undefined}
              className={cn(
                'gap-0 p-0 [&:has(.context-panel)>[data-slot=sheet-close]]:hidden [&:has([aria-label=卡片详情])>[data-slot=sheet-close]]:hidden [&:has([data-agent-panel])>[data-slot=sheet-close]]:hidden',
                readingPanel ? 'w-[min(calc(100vw-32px),640px)]' : 'w-[min(92vw,340px)]',
              )}
              onOpenAutoFocus={() => rememberFocus(panelTrigger)}
              onEscapeKeyDown={guardSheetEscape}
              onCloseAutoFocus={event => restoreFocus(event, panelTrigger)}
            >
              <SheetTitle className="sr-only">{rightPanelLabel}</SheetTitle>
              <div role="complementary" aria-label={rightPanelLabel} className="flex min-h-0 flex-1 flex-col">
                {rightPanel}
              </div>
              {panelModal && overlays}
            </SheetContent>
          )}
        </Sheet>
      )}
    </TooltipProvider>
  );
}
