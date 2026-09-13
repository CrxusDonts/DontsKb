import { useEffect, useState } from 'react';
import type { ExtensionAuth } from '../auth';
import type { ExtensionMessage, Reply } from '../messages';
import { normalizeServer, serverPermission } from '../server';
type Status = Awaited<ReturnType<ExtensionAuth['status']>> & { pendingCount?: number };
export async function request<T>(message: ExtensionMessage): Promise<T> {
  const reply = (await chrome.runtime.sendMessage(message)) as Reply<T>;
  if (!reply?.ok) throw new Error(reply?.errorCode ?? 'REQUEST_FAILED');
  return reply.data;
}
export function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [server, setServer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    const update = () => {
      void request<Status>({ type: 'GET_STATUS' }).then(
        next => {
          if (alive) {
            setStatus(next);
            setServer(value => value || next.server || '');
          }
        },
        () => {
          if (alive) setError('暂时无法连接扩展后台，请重新打开。');
        },
      );
    };
    update();
    const timer = setInterval(update, 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  async function login() {
    setBusy(true);
    setError('');
    try {
      const normalized = normalizeServer(server);
      // Keep this permission call directly in the click handler before any await.
      // Chrome requires a user gesture for runtime host permission requests.
      const granted = await chrome.permissions.request(serverPermission(normalized));
      if (!granted) {
        setError('需要允许访问这台服务器，才能连接收集箱。');
        return;
      }
      setStatus(await request<Status>({ type: 'START_LOGIN', server: normalized }));
    } catch {
      setError('连接失败。请使用服务器的 HTTPS 首页地址后重试。');
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    try {
      setStatus(await request<Status>({ type: 'LOGOUT' }));
    } catch {
      setError('退出尚未确认，请重试。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <main>
      <header>
        <img src="../../icons/32.png" alt="" width="28" height="28" />
        <div>
          <h1>收集箱</h1>
          <p>留住链接与片刻想法</p>
        </div>
      </header>
      {status?.state === 'active' ? (
        <section>
          <p className="connected">已连接</p>
          <p className="server">{status.server}</p>
          <p>账号 {status.identity?.userId}</p>
          <p>{status.pendingCount ?? 0} 条内容等待保存</p>
          <button className="secondary" type="button" onClick={() => void logout()} disabled={busy}>
            退出连接
          </button>
        </section>
      ) : (
        <section>
          <label htmlFor="server">你的 DontsKb 服务器</label>
          <input
            id="server"
            type="url"
            placeholder="https://kb.example.com"
            value={server}
            onChange={event => setServer(event.target.value)}
            autoComplete="url"
            disabled={busy}
          />
          <button type="button" onClick={() => void login()} disabled={busy}>
            {busy ? '正在连接…' : status?.login ? '重新连接' : '连接收集箱'}
          </button>
          {status?.login && (
            <p role="status">
              请在打开的页面确认授权。确认码 <strong>{status.login.userCode}</strong>
            </p>
          )}
          {status?.errorCode && <p role="status">授权未完成，请重新连接。</p>}
        </section>
      )}
      <p className="status" role="status" aria-live="polite">
        {error}
      </p>
    </main>
  );
}
