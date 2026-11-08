import { Button } from '@dontskb/ui/button';
import { Input } from '@dontskb/ui/input';
import { Select } from '@dontskb/ui/select';
import { useEffect, useState } from 'react';
import { AgentSettingsSurface } from './agent-settings-surface';
import { definitelyRejected } from './operation-outcome';
import type { PersonalAgentApi } from './personal-agent-api';

type Connection = Awaited<ReturnType<PersonalAgentApi['connections']>>[number];
type Grant = Awaited<ReturnType<PersonalAgentApi['connectionGrants']>>[number];
const risks = {
  read: '只读查询',
  low: '低风险写入',
  content: '正式内容修改',
  high: '高风险动作',
  denied: '未被服务端允许',
};
export function ConnectionSettingsPanel({
  api,
  scope,
  close,
  presentation = 'dialog',
}: {
  api: PersonalAgentApi;
  scope: string;
  close: () => void;
  presentation?: 'dialog' | 'page';
}) {
  const [profiles, setProfiles] = useState<string[]>([]),
    [rows, setRows] = useState<Connection[]>([]),
    [grants, setGrants] = useState<Grant[]>([]);
  const [name, setName] = useState(''),
    [profile, setProfile] = useState(''),
    [credential, setCredential] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [ready, setReady] = useState(false);
  const key = JSON.stringify(['dontskb:mcp-creation:v1', scope]);
  const [pending, setPending] = useState<{
    operationId: string;
    name: string;
    profile: string;
    credentialConfigured: boolean;
  } | null>(() => {
    try {
      const value = localStorage.getItem(key);
      return value ? JSON.parse(value) : null;
    } catch {
      return null;
    }
  });
  async function load() {
    const [p, c] = await Promise.all([api.profiles(), api.connections()]);
    setProfiles(p);
    setRows(c);
    setGrants((await Promise.all(c.map(x => api.connectionGrants(x.id)))).flat());
    setReady(true);
  }
  useEffect(() => {
    let active = true;
    void Promise.all([api.profiles(), api.connections()])
      .then(async ([p, c]) => {
        const g = (await Promise.all(c.map(x => api.connectionGrants(x.id)))).flat();
        if (active) {
          setProfiles(p);
          setRows(c);
          setGrants(g);
          setReady(true);
        }
      })
      .catch(() => {
        if (active) setError('连接配置尚未读取，请重试。');
      });
    return () => {
      active = false;
    };
  }, [api]);
  async function create() {
    setBusy(true);
    setError('');
    try {
      const intent = pending ?? { operationId: crypto.randomUUID(), name, profile, credentialConfigured: !!credential };
      localStorage.setItem(key, JSON.stringify(intent));
      setPending(intent);
      const acknowledged = (await api.connections()).find(c => c.id === intent.operationId);
      if (!acknowledged) {
        if (intent.credentialConfigured && !credential)
          throw new Error('需要重新输入原连接凭据；凭据不会存入本地草稿。');
        await api.createConnection(intent.operationId, intent.name, intent.profile, credential || undefined);
      }
      localStorage.removeItem(key);
      setPending(null);
      setCredential('');
      setName('');
      await load();
    } catch (e) {
      if (definitelyRejected(e)) {
        localStorage.removeItem(key);
        setPending(null);
      }
      setError(
        e instanceof Error && e.message.startsWith('需要重新输入') ? e.message : '创建结果未确认。可按原操作核实重试。',
      );
    } finally {
      setBusy(false);
    }
  }
  async function action(work: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await work();
      await load();
    } catch {
      setError('操作尚未确认，请重新读取后重试。');
    } finally {
      setBusy(false);
    }
  }
  async function grant(c: Connection, tool: string) {
    const storageKey = JSON.stringify(['dontskb:mcp-grant:v1', scope, c.id, tool]);
    await action(async () => {
      const op = localStorage.getItem(storageKey) ?? crypto.randomUUID();
      localStorage.setItem(storageKey, op);
      try {
        await api.grantConnection(c.id, op, tool, 3600);
        localStorage.removeItem(storageKey);
      } catch (e) {
        if (definitelyRejected(e)) localStorage.removeItem(storageKey);
        throw e;
      }
    });
  }
  return (
    <AgentSettingsSurface
      title="服务连接"
      presentation={presentation}
      close={close}
      className="personal-agent-settings personal-agent-screen m-0 flex h-dvh max-h-dvh w-screen max-w-none flex-col rounded-none sm:m-auto sm:h-auto sm:max-h-[90dvh] sm:max-w-3xl sm:rounded-xl"
    >
      <header className="flex items-center justify-between">
        <h2>服务连接</h2>
        {presentation === 'dialog' ? <Button onClick={close}>关闭连接</Button> : null}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto py-3">
        <p className="text-sm leading-7">
          连接目标由部署侧允许列表限定。先探测工具目录，再逐项授权。只读查询由服务端白名单允许；满足部署契约的写工具只能授权提出申请，每次写入仍须独立确认。远端只读提示不能降低风险。工具授权绑定当前设备一小时，仅用于授权后受理的任务。
        </p>
        {rows.map(c => (
          <section key={c.id} className="my-4 rounded-lg border border-subtle p-3">
            <h3>{c.name}</h3>
            <p className="break-all text-xs text-muted">{c.endpoint}</p>
            <p className="text-sm">
              {c.revokedAt ? '连接已撤销' : c.testedAt ? '目录已探测' : '尚未探测'} ·{' '}
              {c.credentialConfigured ? '凭据已加密配置' : '无凭据'}
            </p>
            {c.errorCode ? <p role="alert">连接不可用；目录探测成功也不代表各工具已验证。</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy || !!c.revokedAt} onClick={() => void action(() => api.probeConnection(c.id))}>
                探测工具目录
              </Button>
              <Button disabled={busy || !!c.revokedAt} onClick={() => void action(() => api.revokeConnection(c.id))}>
                撤销连接
              </Button>
            </div>
            <p className="text-xs text-muted">
              操作申请权限只允许准备提案，正式写入始终逐次确认；高风险操作不使用自动授权。
            </p>
            {c.tools.map(t => (
              <div key={t.name} className="mt-3 border-t border-faint pt-3">
                <p className="break-words text-sm font-medium">
                  {t.name} · {risks[t.risk]}
                </p>
                <p className="whitespace-pre-wrap break-words text-xs text-muted">{t.description}</p>
                {t.risk === 'read' || t.inputSchema['x-dontskb-action'] === true ? (
                  <Button disabled={busy || !!c.revokedAt} onClick={() => void grant(c, t.name)}>
                    {t.risk === 'read' ? '授权此设备查询' : '允许此设备提出操作申请'} {t.name}
                  </Button>
                ) : (
                  <p className="text-xs text-muted">当前不可启用此写入或未分类工具。</p>
                )}
              </div>
            ))}
            {grants
              .filter(g => g.connectionId === c.id)
              .map(g => (
                <div key={g.id} className="mt-3 text-xs">
                  <p>
                    {g.toolName} · {g.currentDevice ? '此设备' : '其他设备'} ·{' '}
                    {g.revokedAt
                      ? '已撤销'
                      : new Date(g.expiresAt).getTime() <= Date.now()
                        ? '已过期'
                        : '有效至 ' + new Date(g.expiresAt).toLocaleString()}
                  </p>
                  {!g.revokedAt && new Date(g.expiresAt).getTime() > Date.now() ? (
                    <Button disabled={busy} onClick={() => void action(() => api.revokeConnectionGrant(g.id))}>
                      撤销工具授权
                    </Button>
                  ) : null}
                </div>
              ))}
          </section>
        ))}
        {profiles.length ? (
          <section className="mt-4 space-y-2">
            <h3>添加连接</h3>
            <label className="block text-sm">
              名称
              <Input
                aria-label="连接名称"
                value={pending?.name ?? name}
                disabled={!!pending || busy}
                maxLength={80}
                onChange={e => setName(e.target.value)}
              />
            </label>
            <Select
              aria-label="部署连接"
              value={pending?.profile ?? profile}
              disabled={!!pending || busy}
              onValueChange={setProfile}
            >
              <option value="">选择部署配置</option>
              {profiles.map(p => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
            <label className="block text-sm">
              Bearer 凭据（可选，仅此次发送）
              <Input
                aria-label="连接凭据"
                type="password"
                autoComplete="off"
                value={credential}
                disabled={busy}
                onChange={e => setCredential(e.target.value)}
              />
            </label>
            <Button disabled={busy || !ready || (!pending && (!name.trim() || !profile))} onClick={() => void create()}>
              {pending ? '按原操作核实连接' : '创建连接'}
            </Button>
          </section>
        ) : ready ? (
          <p className="text-sm text-muted">服务端尚未配置允许的远程连接。</p>
        ) : null}
        {error ? <p role="alert">{error}</p> : null}
      </div>
      <footer className="border-t border-subtle pt-3">
        <Button disabled={busy} onClick={() => void action(load)}>
          重新读取连接
        </Button>
      </footer>
    </AgentSettingsSurface>
  );
}
