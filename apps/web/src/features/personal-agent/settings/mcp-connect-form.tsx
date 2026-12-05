import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { useEffect, useId, useRef, useState } from 'react';
import type { PersonalAgentApi } from '../personal-agent-api';
import { definitelyRejected } from '../runtime/operation-outcome';

export type McpConnection = BackendComponents['schemas']['AgentMcpConnection'];
export type McpOption = BackendComponents['schemas']['AgentMcpOption'];
export const connectionReady = (c: McpConnection) =>
  !c.revokedAt && !c.errorCode && !!c.testedAt && ['authorized', 'not_required'].includes(c.authorizationStatus);

export function McpConnectForm({
  api,
  scope,
  options,
  service,
  existing,
  onConnected,
}: {
  api: PersonalAgentApi;
  scope: string;
  options: McpOption[];
  service?: string;
  existing?: McpConnection;
  onConnected: (connection: McpConnection) => void;
}) {
  const fieldId = useId();
  const choices = service ? options.filter(o => o.profile === service) : options;
  const [profile, setProfile] = useState(existing?.profile ?? service ?? choices[0]?.profile ?? 'github');
  const option = options.find(o => o.profile === profile);
  const [name, setName] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [mode, setMode] = useState<McpConnection['authMode']>(
    existing?.authMode ?? (option?.oauthAvailable ? 'oauth' : profile === 'github' ? 'bearer' : 'none'),
  );
  const [credential, setCredential] = useState('');
  const [created, setCreated] = useState(existing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');
  const [expires, setExpires] = useState(0);
  const mounted = useRef(false);
  const sending = useRef(false);
  const callback = useRef(onConnected);
  callback.current = onConnected;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!url || !created) return;
    let active = true,
      inflight = false;
    async function check() {
      if (!active || inflight) return;
      if (Date.now() >= expires) {
        setUrl('');
        setError('浏览器授权已过期，请重新授权。');
        return;
      }
      inflight = true;
      try {
        const c = (await api.connections()).find(row => row.id === created?.id);
        if (active && c && c.authorizationStatus === 'authorized') {
          const verified = connectionReady(c) ? c : await api.probeConnection(c.id);
          if (!active) return;
          setUrl('');
          setCreated(verified);
          if (connectionReady(verified)) callback.current(verified);
          else setError('已授权，但未能读取工具目录。请重新检测。');
        } else if (
          active &&
          c &&
          (c.revokedAt || c.errorCode || ['expired', 'required'].includes(c.authorizationStatus))
        ) {
          setError('连接尚未就绪，请重新授权或检测。');
          setUrl('');
          setCreated(c);
        }
      } catch {
        /* A later poll or a window focus retries this read. */
      } finally {
        inflight = false;
      }
    }
    const timer = window.setInterval(() => void check(), 3000);
    window.addEventListener('focus', check);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, [api, url, created, expires]);
  function changeProfile(value: string) {
    setProfile(value);
    setCredential('');
    setError('');
    setMode(options.find(o => o.profile === value)?.oauthAvailable ? 'oauth' : value === 'github' ? 'bearer' : 'none');
  }
  const displayName = name.trim() || (profile === 'github' ? 'GitHub' : profile === 'custom' ? '' : profile);
  async function connect() {
    if (sending.current) return;
    if (profile === 'custom' && !created) {
      try {
        const u = new URL(endpoint);
        if (u.protocol !== 'https:' || u.username || u.password || u.hash || u.search) throw new Error();
      } catch {
        setError('请输入不含凭据、查询参数和片段的 HTTPS 服务地址。');
        return;
      }
    }
    sending.current = true;
    setBusy(true);
    setError('');
    // Open on the user gesture so browsers can present the provider without losing the task tab.
    const popup = mode === 'oauth' ? window.open('about:blank', '_blank') : null;
    if (popup) popup.opener = null;
    const key = JSON.stringify([
      'dontskb:mcp-create:v2',
      scope,
      profile,
      displayName,
      profile === 'custom' ? endpoint.trim() : '',
      mode,
    ]);
    try {
      const prior = sessionStorage.getItem(key);
      const op = prior ?? crypto.randomUUID();
      let c = created;
      if (!c && prior) {
        c = (await api.connections()).find(row => row.id === op && !row.revokedAt);
        if (!mounted.current) {
          popup?.close();
          return;
        }
        if (c) {
          sessionStorage.removeItem(key);
          setCreated(c);
          setCredential('');
        }
      }
      if (!c) {
        sessionStorage.setItem(key, op);
        c = await api.createConnection({
          operationId: op,
          name: displayName,
          profile,
          authMode: mode,
          ...(profile === 'custom' ? { endpoint: endpoint.trim() } : {}),
          ...(mode === 'bearer' ? { credential } : {}),
        });
        sessionStorage.removeItem(key);
        if (!mounted.current) {
          popup?.close();
          return;
        }
        setCreated(c);
        setCredential('');
      }
      if (!mounted.current) {
        popup?.close();
        return;
      }
      if (mode === 'oauth' && c.authorizationStatus !== 'authorized') {
        const authorization = await api.startConnectionOAuth(c.id);
        if (!mounted.current) {
          popup?.close();
          return;
        }
        const target = new URL(authorization.authorizationUrl);
        if (target.protocol !== 'https:' || target.username || target.password) throw new Error('授权地址无效。');
        setExpires(Date.parse(authorization.expiresAt));
        setUrl(target.href);
        if (popup) popup.location.replace(target.href);
      } else {
        const ready = connectionReady(c) ? c : await api.probeConnection(c.id);
        if (mounted.current) {
          if (!connectionReady(ready)) throw new Error('未能读取服务工具，请检查凭据或重试检测。');
          callback.current(ready);
        }
      }
    } catch (e) {
      popup?.close();
      if (definitelyRejected(e)) sessionStorage.removeItem(key);
      if (mounted.current) setError(e instanceof Error ? e.message : '连接失败，请重试。');
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <div className="space-y-3 py-2 text-sm">
      {!existing && (
        <>
          {!service && (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={`${fieldId}-profile`}>服务</label>
              <Select value={profile} disabled={busy || !!created} onValueChange={changeProfile}>
                <SelectTrigger id={`${fieldId}-profile`} aria-label="服务" size="sm" className="min-w-[160px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {choices.map(o => (
                    <SelectItem key={o.profile} value={o.profile}>
                      {o.profile === 'github' ? 'GitHub' : o.profile === 'custom' ? '自定义 MCP' : o.profile}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {profile === 'custom' && (
            <>
              <Input
                aria-label="连接名称"
                placeholder="连接名称"
                value={name}
                disabled={busy || !!created}
                onChange={e => setName(e.target.value)}
              />
              <Input
                aria-label="MCP 服务地址"
                placeholder="https://…/mcp"
                value={endpoint}
                disabled={busy || !!created}
                onChange={e => setEndpoint(e.target.value)}
              />
            </>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={`${fieldId}-mode`}>认证方式</label>
            <Select
              value={mode}
              disabled={busy || !!created}
              onValueChange={value => {
                setMode(value as McpConnection['authMode']);
                setCredential('');
              }}
            >
              <SelectTrigger id={`${fieldId}-mode`} aria-label="认证方式" size="sm" className="min-w-[160px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {option?.oauthAvailable && <SelectItem value="oauth">浏览器授权</SelectItem>}
                <SelectItem value="bearer">访问令牌</SelectItem>
                {profile !== 'github' && <SelectItem value="none">无需凭据</SelectItem>}
              </SelectContent>
            </Select>
          </div>
          {mode === 'bearer' && !created && (
            <label className="block">
              {profile === 'github' ? 'GitHub 访问令牌' : 'Bearer 令牌'}
              <Input
                type="password"
                autoComplete="off"
                value={credential}
                onChange={e => setCredential(e.target.value)}
              />
            </label>
          )}
          {profile === 'github' && mode === 'bearer' && !created && (
            <p className="text-xs text-kb-fg-muted">选择目标仓库，按用途授予 Pull requests 读取或 Issues 写入权限。</p>
          )}
        </>
      )}
      {created && !existing && error && !url && (
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api.revokeConnection(created.id);
              if (mounted.current) {
                setCreated(undefined);
                setError('');
                setCredential('');
              }
            } catch {
              if (mounted.current) setError('未能断开此连接，请重试。');
            } finally {
              if (mounted.current) setBusy(false);
            }
          }}
        >
          断开并重新连接
        </Button>
      )}
      {url && (
        <a className="text-kb-amber underline" href={url} target="_blank" rel="noopener noreferrer">
          打开服务授权页
        </a>
      )}
      {error && (
        <p role="alert" className="text-kb-danger">
          {error}
        </p>
      )}
      <Button
        busy={busy}
        aria-label={busy ? '正在连接…' : undefined}
        size="sm"
        disabled={
          busy ||
          !option ||
          (!created &&
            (!displayName || (profile === 'custom' && !endpoint.trim()) || (mode === 'bearer' && !credential)))
        }
        onClick={() => void connect()}
      >
        {url
          ? '重新打开授权'
          : mode === 'oauth'
            ? '前往授权'
            : created
              ? '重新检测'
              : profile === 'github'
                ? '连接 GitHub'
                : '连接服务'}
      </Button>
    </div>
  );
}
