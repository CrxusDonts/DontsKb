import { CaretUpIcon, UserCircleIcon } from '@phosphor-icons/react';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { registerDesktopDeparture } from '../../platform/desktop-lifecycle';
import { Button } from '../../ui/button';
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
export function useLogoutDeparture() {
  return useContext(LogoutContext)?.register ?? ignoreRegistration;
}

export function SessionBoundary({
  children,
  session,
}: {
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
  useEffect(
    () =>
      session.subscribe?.(event => {
        if (event !== 'signed-out') return;
        void queryClient.cancelQueries();
        queryClient.clear();
        setSignedOut(true);
      }),
    [queryClient, session],
  );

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
          className="login-error m-0 border-b border-subtle bg-panel px-4 py-3 text-sm leading-6 text-danger"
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
      {signedOut ? <LoginPage /> : children}
    </LogoutContext.Provider>
  );
}

export function LogoutButton() {
  const context = useContext(LogoutContext);
  if (context === null) return null;
  return (
    <Button
      variant="ghost"
      className="save-status-trigger min-h-10 justify-start text-sm"
      type="button"
      disabled={context.busy}
      onClick={() => void context.logout()}
    >
      {context.busy ? '正在退出…' : '退出登录'}
    </Button>
  );
}

export function AccountMenu({ compact = false, actions }: { compact?: boolean; actions?: ReactNode }) {
  const context = useContext(LogoutContext);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    root.current
      ?.querySelector<HTMLButtonElement>(':scope > [role="dialog"] button:not(:disabled)')
      ?.focus({ preventScroll: true });
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);
  if (!context && actions === undefined) return null;
  return (
    <div
      className={`account-menu relative min-w-0 ${compact ? 'account-menu-compact' : 'w-full'}`}
      ref={root}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing && open) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus({ preventScroll: true });
        }
      }}
    >
      <Button
        ref={trigger}
        variant="ghost"
        className={`account-trigger min-h-11 w-full min-w-0 gap-3 rounded-lg px-3 text-sm text-muted hover:bg-hover aria-expanded:bg-selected aria-expanded:text-accent ${compact ? 'size-10 min-w-10 justify-center px-2 pointer-coarse:size-11 pointer-coarse:min-w-11' : 'justify-start [&>svg:last-child]:ml-auto'}`}
        type="button"
        aria-label="账号菜单"
        title="账号菜单"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(value => !value)}
      >
        <UserCircleIcon size={24} aria-hidden="true" />
        {!compact && (
          <>
            <span>我的账号</span>
            <CaretUpIcon size={14} aria-hidden="true" />
          </>
        )}
      </Button>
      {open && (
        <div
          className={`account-popover absolute ${compact ? 'top-[calc(100%+0.5rem)] right-0 bottom-auto left-auto' : 'bottom-[calc(100%+0.5rem)] left-0'} z-50 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-subtle bg-raised p-3 text-foreground shadow-[var(--shadow-overlay)] [&>strong]:block [&>strong]:px-2 [&>strong]:pt-1 [&>strong]:text-sm [&>strong]:font-medium [&>p]:mt-1 [&>p]:mb-3 [&>p]:px-2 [&>p]:text-xs [&>p]:leading-5 [&>p]:text-muted [&>button]:w-full [&>button]:justify-start [&>a]:flex [&>a]:min-h-10 [&>a]:items-center [&>a]:gap-2 [&>a]:rounded-lg [&>a]:px-3 [&>a]:text-sm [&>a]:text-muted [&>a]:no-underline [&>a:hover]:bg-hover`}
          id={id}
          role="dialog"
          aria-label="账号"
          onMouseDown={event => {
            if (event.button !== 0) return;
            const button = event.target instanceof Element ? event.target.closest('button') : null;
            if (!(button instanceof HTMLButtonElement) || button.disabled) return;
            event.preventDefault();
            button.focus({ preventScroll: true });
          }}
        >
          <strong>我的账号</strong>
          <p>当前已登录 · 私有工作区</p>
          {actions}
          {context === null ? null : <LogoutButton />}
        </div>
      )}
    </div>
  );
}
