import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { Checkbox } from '@dontskb/ui/kit/checkbox';
import { Input } from '@dontskb/ui/kit/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { useEffect, useState } from 'react';
import { SettingsRow } from '../../settings/settings-layout';
import type { PersonalAgentApi } from '../personal-agent-api';
import { definitelyRejected } from '../runtime/operation-outcome';
import { AgentSettingsSurface } from './agent-settings-surface';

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
  onReady,
}: {
  api: PersonalAgentApi;
  scope: string;
  close: () => void;
  presentation?: 'dialog' | 'page';
  onReady?: () => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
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
  const settled = ready || !!error;
  useEffect(() => {
    if (settled) onReady?.();
  }, [settled, onReady]);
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
      description="连接目标由部署侧允许列表限定。先检测工具目录，再逐项授权；写工具授权只允许提出申请，每次写入仍须独立确认。工具授权绑定当前设备一小时，仅用于授权后受理的任务。"
      presentation={presentation}
      close={close}
      titleControl={
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void action(load)}>
          重新读取连接
        </Button>
      }
    >
      {ready && profiles.length > 0 && rows.length === 0 && (
        <SettingsRow label="还没有远程连接" description="点击下方「新建连接」可基于部署配置新增连接。" />
      )}
      {rows.map(c => (
        <SettingsRow
          key={c.id}
          label={c.name}
          description={c.endpoint}
          control={
            <div className="flex flex-wrap items-center gap-1">
              <Badge tone={c.revokedAt ? 'neutral' : c.errorCode ? 'danger' : c.testedAt ? 'success' : 'warning'}>
                {c.revokedAt ? '连接已撤销' : c.errorCode ? '连接不可用' : c.testedAt ? '目录已探测' : '尚未探测'}
              </Badge>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy || !!c.revokedAt}
                onClick={() => void action(() => api.probeConnection(c.id))}
              >
                检测
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={busy || !!c.revokedAt}
                onClick={() => void action(() => api.revokeConnection(c.id))}
              >
                撤销
              </Button>
            </div>
          }
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] text-kb-fg-faint">
              {c.credentialConfigured ? '凭据已加密配置' : '无凭据'}
            </span>
            <Button
              variant="ghost"
              size="sm"
              aria-label={`${c.name} 工具授权`}
              aria-expanded={expanded === c.id}
              onClick={() => setExpanded(expanded === c.id ? null : c.id)}
            >
              工具授权
            </Button>
          </div>
          {c.errorCode && (
            <p role="alert" className="text-[12px] text-kb-danger">
              连接不可用；目录探测成功也不代表各工具已验证。
            </p>
          )}
          {expanded === c.id && (
            <div className="mt-2 space-y-3 border-0 border-t border-solid border-kb-line pt-3">
              <p className="m-0 text-[11.5px] text-kb-fg-muted">
                操作申请权限只允许准备提案，正式写入始终逐次确认；高风险操作不使用自动授权。
              </p>
              {c.tools.map(t => {
                const active = grants.find(
                  g =>
                    g.connectionId === c.id &&
                    g.toolName === t.name &&
                    g.currentDevice &&
                    !g.revokedAt &&
                    new Date(g.expiresAt).getTime() > Date.now(),
                );
                const allowed = t.risk === 'read' || t.inputSchema['x-dontskb-action'] === true;
                return (
                  <div key={t.name} className="space-y-1">
                    <label className="flex items-center gap-2 text-[12px]">
                      <Checkbox
                        aria-label={`${t.risk === 'read' ? '授权此设备查询' : '允许此设备提出操作申请'} ${t.name}`}
                        checked={!!active}
                        disabled={busy || !!c.revokedAt || !allowed}
                        onCheckedChange={checked => {
                          if (checked) void grant(c, t.name);
                          else if (active) void action(() => api.revokeConnectionGrant(active.id));
                        }}
                      />
                      <span className="min-w-0 break-words">
                        {t.name} · {risks[t.risk]}
                      </span>
                    </label>
                    <p className="m-0 whitespace-pre-wrap break-words text-[11.5px] text-kb-fg-faint">
                      {t.description}
                    </p>
                    {!allowed && <p className="text-[11.5px] text-kb-fg-muted">当前不可启用此写入或未分类工具。</p>}
                  </div>
                );
              })}
              {grants
                .filter(g => g.connectionId === c.id)
                .map(g => (
                  <div key={g.id} className="text-[11.5px] text-kb-fg-muted">
                    <span>
                      {g.toolName} · {g.currentDevice ? '此设备' : '其他设备'} ·{' '}
                      {g.revokedAt
                        ? '已撤销'
                        : new Date(g.expiresAt).getTime() <= Date.now()
                          ? '已过期'
                          : '有效至 ' + new Date(g.expiresAt).toLocaleString(undefined, { hour12: false })}
                    </span>
                    {!g.revokedAt && new Date(g.expiresAt).getTime() > Date.now() && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => void action(() => api.revokeConnectionGrant(g.id))}
                      >
                        撤销工具授权
                      </Button>
                    )}
                  </div>
                ))}
            </div>
          )}
        </SettingsRow>
      ))}
      {!!profiles.length && (
        <SettingsRow
          label="新建连接"
          control={
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={creating || !!pending}
              onClick={() => setCreating(value => !value)}
            >
              新建连接
            </Button>
          }
        >
          {(creating || pending) && (
            <div className="space-y-3">
              <label className="block text-[12px]">
                名称
                <Input
                  aria-label="连接名称"
                  value={pending?.name ?? name}
                  disabled={!!pending || busy}
                  maxLength={80}
                  onChange={e => setName(e.target.value)}
                />
              </label>
              <Select value={pending?.profile ?? profile} disabled={!!pending || busy} onValueChange={setProfile}>
                <SelectTrigger aria-label="部署连接">
                  <SelectValue placeholder="选择部署配置" />
                </SelectTrigger>
                <SelectContent>
                  {profiles.map(p => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <label className="block text-[12px]">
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
              <Button
                size="sm"
                disabled={busy || !ready || (!pending && (!name.trim() || !profile))}
                onClick={() => void create()}
              >
                {pending ? '按原操作核实连接' : '创建连接'}
              </Button>
            </div>
          )}
        </SettingsRow>
      )}
      {ready && !profiles.length && <SettingsRow label="服务端尚未配置允许的远程连接。" />}
      {error && (
        <div role="alert" className="px-4 py-3 text-[12px] text-kb-danger">
          {error}
        </div>
      )}
    </AgentSettingsSurface>
  );
}
