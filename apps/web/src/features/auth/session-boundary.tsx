import { Button } from '@dontskb/ui/kit/button';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { registerDesktopDeparture } from '../../platform/desktop-lifecycle';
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
          className="login-error m-0 border-b-[0.5px] border-kb-hairline bg-kb-glass-chrome px-4 py-3 text-sm leading-6 text-kb-danger"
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
          busy={busy}
          aria-label={busy ? '正在退出…' : undefined}
          onClick={() => void logout()}
        >
          重试退出
        </Button>
      ) : null}
      {signedOut ? <LoginPage {...(loginRedirectTo === undefined ? {} : { redirectTo: loginRedirectTo })} /> : children}
    </LogoutContext.Provider>
  );
}
