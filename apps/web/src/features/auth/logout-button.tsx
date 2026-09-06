import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthSession } from './auth-session';
import { LoginPage } from './login-page';

type DepartureGuard = () => Promise<boolean>;
const LogoutContext = createContext<{
  logout: () => Promise<void>;
  register: (guard: DepartureGuard) => () => void;
  busy: boolean;
} | null>(null);
const ignoreRegistration = (_guard: DepartureGuard) => () => {};
export function useLogoutDeparture() { return useContext(LogoutContext)?.register ?? ignoreRegistration; }

export function SessionBoundary({ children, session }: { children: ReactNode; session: Pick<AuthSession, 'hasSession'> & Partial<Pick<AuthSession, 'logout' | 'subscribe'>> }) {
  const queryClient = useQueryClient();
  const guardRef = useRef<DepartureGuard | undefined>(undefined);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const register = useCallback((guard: DepartureGuard) => {
    guardRef.current = guard;
    return () => { if (guardRef.current === guard) guardRef.current = undefined; };
  }, []);
  useEffect(() => session.subscribe?.((event) => {
    if (event !== 'signed-out') return;
    void queryClient.cancelQueries();
    queryClient.clear();
    setSignedOut(true);
  }), [queryClient, session]);

  const logout = async () => {
    if (busyRef.current || session.logout === undefined) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      if (guardRef.current !== undefined && !await guardRef.current()) return;
      const result = await session.logout();
      setSignedOut(true);
      setMessage(result.remoteRevoked ? '已退出登录。' : '仅完成本机退出，未能确认服务器会话已撤销。请检查网络；该会话可能仍有效。');
    } catch {
      setMessage('无法完成退出，请检查本地草稿保存状态后重试。');
    } finally { busyRef.current = false; setBusy(false); }
  };
  return (
    <LogoutContext.Provider value={{ logout, register, busy }}>
      {message === null ? null : <p className="login-error" role="status">{message}</p>}
      {signedOut ? <LoginPage /> : children}
    </LogoutContext.Provider>
  );
}

export function LogoutButton() {
  const context = useContext(LogoutContext);
  if (context === null) return null;
  return <button className="save-status-trigger" type="button" disabled={context.busy} onClick={() => void context.logout()}>{context.busy ? '正在退出…' : '退出登录'}</button>;
}
