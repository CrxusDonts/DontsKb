import {
  ChevronUp as CaretUpIcon,
  Settings as GearSixIcon,
  Keyboard as KeyboardIcon,
  LogOut as SignOutIcon,
  Trash2 as TrashIcon,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { registerDesktopDeparture } from '../../platform/desktop-lifecycle';
import { Button } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem as MenuItem,
} from '@dontskb/ui/kit/dropdown-menu';
import type { AuthSession } from './auth-session';
import { LoginPage } from './login-page';

type DepartureGuard = () => Promise<boolean>;
type GuardOptions = { isBusy?: () => boolean };
const LogoutContext = createContext<{
  logout: () => Promise<void>;
  register: (guard: DepartureGuard, options?: GuardOptions) => () => void;
  busy: boolean;
} | null>(null);
const ignoreRegistration = (_guard: DepartureGuard, _options?: GuardOptions) => () => {};
export function useLogout() {
  const context = useContext(LogoutContext);
  return context === null ? null : { logout: context.logout, busy: context.busy };
}

export function useLogoutDeparture() {
  return useContext(LogoutContext)?.register ?? ignoreRegistration;
}

export function SessionBoundary({
  children,
  session,
  loginRedirectTo,
  enforceSession = true,
}: {
  loginRedirectTo?: string | undefined;
  enforceSession?: boolean;
  children: ReactNode;
  session: Pick<AuthSession, 'hasSession'> & Partial<Pick<AuthSession, 'logout' | 'subscribe'>>;
}) {
  const queryClient = useQueryClient();
  const guards = useRef(new Map<symbol, { check: DepartureGuard; options: GuardOptions }>());
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [retryLogout, setRetryLogout] = useState(false);
  const register = useCallback((guard: DepartureGuard, options: GuardOptions = {}) => {
    const token = Symbol('logout guard');
    guards.current.set(token, { check: guard, options });
    return () => {
      guards.current.delete(token);
    };
  }, []);
  useLayoutEffect(() => {
    let active = true;
    const markSignedOut = () => {
      void queryClient.cancelQueries();
      queryClient.clear();
      setSignedOut(true);
    };
    const unsubscribe = session.subscribe?.(event => {
      if (event === 'signed-in') {
        active = false;
        setSignedOut(false);
        setMessage(null);
        setRetryLogout(false);
        return;
      }
      active = false;
      markSignedOut();
    });
    if (enforceSession) {
      void session
        .hasSession()
        .then(has => {
          if (active && !has) markSignedOut();
        })
        .catch(() => {});
    }
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [enforceSession, queryClient, session]);

  useEffect(
    () =>
      registerDesktopDeparture(async () => {
        if (busyRef.current) return false;
        busyRef.current = true;
        setBusy(true);
        try {
          const snapshot = [...guards.current.entries()].reverse();
          const blocked = snapshot.find(([, guard]) => guard.options.isBusy?.());
          if (blocked) {
            await blocked[1].check();
            return false;
          }
          for (const [token, guard] of snapshot) {
            if (guards.current.has(token) && !(await guard.check())) return false;
          }
          return ![...guards.current.keys()].some(token => !snapshot.some(([checked]) => checked === token));
        } finally {
          busyRef.current = false;
          setBusy(false);
        }
      }),
    [],
  );

  const logout = async () => {
    if (busyRef.current || session.logout === undefined) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const snapshot = [...guards.current.entries()].reverse();
      // Busy/unknown work vetoes before any discard confirmation. Otherwise the
      // latest mounted (innermost) guard runs first, then every surviving parent.
      const blocked = snapshot.find(([, guard]) => guard.options.isBusy?.());
      if (blocked) {
        await blocked[1].check();
        return;
      }
      for (const [token, guard] of snapshot) {
        if (guards.current.has(token) && !(await guard.check())) return;
      }
      // New UI mounted during an asynchronous confirmation has not been checked.
      if ([...guards.current.keys()].some(token => !snapshot.some(([checked]) => checked === token))) return;
      const result = await session.logout();
      setRetryLogout(false);
      setSignedOut(true);
      setMessage(
        result.remoteRevoked
          ? '已退出登录。'
          : '仅完成本机退出，未能确认服务器会话已撤销。请检查网络；该会话可能仍有效。',
      );
    } catch {
      setRetryLogout(true);
      setMessage('无法完成退出，请检查本地保存或凭据存储状态后重试。');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  return (
    <LogoutContext.Provider value={{ logout, register, busy }}>
      {message === null ? null : (
        <p
          className="login-error m-0 border-b border-kb-line bg-kb-subtle px-4 py-3 text-sm leading-6 text-kb-danger"
          role="status"
        >
          {message}
        </p>
      )}
      {retryLogout ? (
        <Button
          variant="ghost"
          className="save-status-trigger min-h-10 justify-start text-sm"
          type="button"
          disabled={busy}
          onClick={() => void logout()}
        >
          {busy ? '正在退出…' : '重试退出'}
        </Button>
      ) : null}
      {signedOut ? <LoginPage {...(loginRedirectTo === undefined ? {} : { redirectTo: loginRedirectTo })} /> : children}
    </LogoutContext.Provider>
  );
}

export function LogoutButton({
  menuItem = false,
  onBeforeLogout,
}: {
  menuItem?: boolean;
  onBeforeLogout?: () => void;
} = {}) {
  const context = useLogout();
  if (context === null) return null;
  const logout = () => {
    onBeforeLogout?.();
    void context.logout();
  };
  if (menuItem) {
    return (
      <MenuItem disabled={context.busy} onSelect={logout}>
        <SignOutIcon size={18} aria-hidden="true" />
        {context.busy ? '正在退出…' : '退出登录'}
      </MenuItem>
    );
  }
  return (
    <Button
      variant="ghost"
      className="save-status-trigger min-h-10 justify-start text-sm"
      type="button"
      disabled={context.busy}
      onClick={logout}
    >
      {context.busy ? '正在退出…' : '退出登录'}
    </Button>
  );
}

export function AccountMenu({
  compact = false,
  onSettings,
  onOpenTrash,
  onOpenShortcuts,
}: {
  compact?: boolean;
  onSettings?: () => void;
  onOpenTrash?: () => void;
  onOpenShortcuts?: () => void;
}) {
  const context = useContext(LogoutContext);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const leavingByTab = useRef(false);
  const close = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  const activate = (action: () => void) => {
    // Child dialogs must capture the persistent trigger, not a menu item that unmounts.
    close();
    action();
  };
  if (!context && !onSettings && !onOpenTrash && !onOpenShortcuts) return null;
  return (
    <DropdownMenu
      modal={false}
      open={open}
      onOpenChange={next => {
        if (next) leavingByTab.current = false;
        setOpen(next);
      }}
    >
      <div
        className={`account-menu relative min-w-0 ${compact ? 'account-menu-compact' : 'w-full'}`}
        onKeyDown={event => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing && open) {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button
            ref={trigger}
            variant="ghost"
            className={`account-trigger min-h-11 w-full min-w-0 gap-3 rounded-lg px-3 text-sm text-kb-fg-muted hover:bg-kb-subtle aria-expanded:bg-kb-tint aria-expanded:text-kb-tint-fg ${compact ? 'size-10 min-w-10 justify-center px-2 pointer-coarse:size-11 pointer-coarse:min-w-11' : 'justify-start [&>svg:last-child]:ml-auto'}`}
            type="button"
            aria-label="设置与帮助"
            title="设置与帮助"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-controls={open ? id : undefined}
          >
            <GearSixIcon size={21} className="shrink-0" aria-hidden="true" />
            {!compact && (
              <>
                <span className="grid min-w-0 gap-0.5 text-left">
                  <span className="truncate font-medium text-kb-fg">设置与帮助</span>
                  <span className="truncate text-xs text-kb-fg-muted">个人工作区</span>
                </span>
                <CaretUpIcon size={14} className="shrink-0" aria-hidden="true" />
              </>
            )}
          </Button>
        </DropdownMenuTrigger>
        {open && (
          <DropdownMenuContent
            className={`account-popover ${compact ? 'w-64' : 'w-(--radix-dropdown-menu-trigger-width) min-w-0'} max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-5rem)] p-2 [&_svg]:shrink-0`}
            id={id}
            aria-label="工作区工具"
            align={compact ? 'end' : 'start'}
            side={compact ? 'bottom' : 'top'}
            onEscapeKeyDown={event => {
              if (event.isComposing) event.preventDefault();
            }}
            onCloseAutoFocus={event => {
              if (leavingByTab.current) event.preventDefault();
            }}
            onKeyDownCapture={event => {
              if (event.nativeEvent.isComposing) {
                event.stopPropagation();
                return;
              }
              if (event.key === 'Tab') {
                leavingByTab.current = true;
                setOpen(false);
                trigger.current?.focus();
                event.stopPropagation();
              }
            }}
          >
            {(onSettings || onOpenTrash) && (
              <div role="group" aria-label="工作区">
                <p className="m-0 px-3 pt-2 pb-1 text-xs text-kb-fg-muted">工作区</p>
                {onSettings && (
                  <MenuItem onSelect={() => activate(onSettings)}>
                    <GearSixIcon size={18} aria-hidden="true" />
                    设置
                  </MenuItem>
                )}
                {onOpenTrash && (
                  <MenuItem onSelect={() => activate(onOpenTrash)}>
                    <TrashIcon size={18} aria-hidden="true" />
                    回收站
                  </MenuItem>
                )}
              </div>
            )}
            {onOpenShortcuts && (
              <div role="group" aria-label="帮助" className="mt-2 border-0 border-t border-solid border-kb-line pt-1">
                <p className="m-0 px-3 pt-2 pb-1 text-xs text-kb-fg-muted">帮助</p>
                <MenuItem onSelect={() => activate(onOpenShortcuts)}>
                  <KeyboardIcon size={18} aria-hidden="true" />
                  <span>键盘快捷键</span>
                  <kbd className="ml-auto text-xs text-kb-fg-muted">⌘ /</kbd>
                </MenuItem>
              </div>
            )}
            {context !== null && (
              <div
                role="group"
                aria-label="登录会话"
                className="mt-2 border-0 border-t border-solid border-kb-line pt-1"
              >
                <p className="m-0 px-3 pt-2 pb-1 text-xs text-kb-fg-muted">已登录 · 私有工作区</p>
                <LogoutButton menuItem onBeforeLogout={close} />
              </div>
            )}
          </DropdownMenuContent>
        )}
      </div>
    </DropdownMenu>
  );
}
