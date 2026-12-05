import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { useEffect, useRef, useState } from 'react';
import { Confirmation } from '../cuelark/confirmation';
import type { PersonalAgentApi } from '../personal-agent-api';
import { connectionReady, McpConnectForm, type McpConnection, type McpOption } from '../settings/mcp-connect-form';

const ADD_CONNECTION = '__add_connection__';

type Access = BackendComponents['schemas']['AgentMcpAccess'];
type Proposal = BackendComponents['schemas']['AgentProposal'];
export function McpAccessCard({
  api,
  scope,
  proposal,
  access,
  status,
  busy,
  canDispatch,
  onDecision,
  onReject,
}: {
  api: PersonalAgentApi;
  scope: string;
  proposal: Proposal;
  access: Access | null | undefined;
  status: string;
  busy: boolean;
  canDispatch: (digest: string) => boolean;
  onDecision: (result: Proposal) => void;
  onReject: () => void;
}) {
  const [options, setOptions] = useState<McpOption[]>([]);
  const [connections, setConnections] = useState<McpConnection[]>([]);
  const [selected, setSelected] = useState('');
  const [resource, setResource] = useState(access?.suggestedResource ?? '');
  const [loaded, setLoaded] = useState(false),
    [error, setError] = useState(''),
    [sending, setSending] = useState(false);
  const [reload, setReload] = useState(0);
  const active = useRef(false),
    lock = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => setResource(access?.suggestedResource ?? ''), [access?.suggestedResource]);
  useEffect(() => {
    if (!access || status !== 'pending') return;
    let live = true;
    void Promise.all([api.connections(), api.connectionOptions()])
      .then(([rows, choices]) => {
        if (!live) return;
        const valid = rows.filter(c => !c.revokedAt && c.profile === access.service);
        setConnections(valid);
        setOptions(choices);
        setLoaded(true);
        setError('');
        setSelected(valid.find(connectionReady)?.id ?? valid.find(c => c.authMode === 'oauth')?.id ?? '');
      })
      .catch(() => {
        if (live) setError('未能读取服务连接。');
      });
    return () => {
      live = false;
    };
  }, [api, access?.service, status, reload]);
  function connected(c: McpConnection) {
    setConnections(rows => [...rows.filter(row => row.id !== c.id), c]);
    setSelected(c.id);
    setError('');
  }
  const github = access?.service === 'github';
  const target = github ? resource.trim() : 'connection';
  const connection = connections.find(c => c.id === selected);
  async function allow() {
    if (lock.current || !connection || !connectionReady(connection) || !target || !canDispatch(proposal.digest)) return;
    const key = JSON.stringify(['dontskb:mcp-authorization', scope, proposal.id, proposal.digest, selected, target]);
    lock.current = true;
    setSending(true);
    setError('');
    try {
      const operationId = sessionStorage.getItem(key) ?? crypto.randomUUID();
      sessionStorage.setItem(key, operationId);
      const result = await api.authorizeMcp(proposal.id, {
        operationId,
        digest: proposal.digest,
        connectionId: selected,
        resource: target,
      });
      sessionStorage.removeItem(key);
      if (active.current) onDecision(result);
    } catch {
      if (active.current) setError('授权结果尚未确认，可以用相同范围重试。');
    } finally {
      lock.current = false;
      if (active.current) setSending(false);
    }
  }
  return (
    <Confirmation
      title={`${github ? 'GitHub' : (access?.service ?? '服务')} 访问授权`}
      description={access?.reason}
      className="text-sm"
    >
      {status === 'pending' && access && (
        <>
          {loaded && (
            <>
              {!!connections.length && (
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={`mcp-connection-${proposal.id}`}>使用连接</label>
                  <Select
                    disabled={busy || sending}
                    value={selected || ADD_CONNECTION}
                    onValueChange={value => setSelected(value === ADD_CONNECTION ? '' : value)}
                  >
                    <SelectTrigger
                      id={`mcp-connection-${proposal.id}`}
                      aria-label="使用连接"
                      size="sm"
                      className="min-w-[160px]"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {connections.map(row => (
                        <SelectItem key={row.id} value={row.id}>
                          {row.name}
                        </SelectItem>
                      ))}
                      <SelectItem value={ADD_CONNECTION}>添加连接</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
              {(!connection || !connectionReady(connection)) && (
                <McpConnectForm
                  key={selected}
                  api={api}
                  scope={scope}
                  service={access.service}
                  options={options}
                  {...(connection ? { existing: connection } : {})}
                  onConnected={connected}
                />
              )}
              {github ? (
                <label className="block">
                  允许访问的仓库
                  <Input
                    aria-label="允许访问的仓库"
                    value={resource}
                    onChange={e => setResource(e.target.value)}
                    placeholder="owner/repo"
                    disabled={busy || sending}
                  />
                </label>
              ) : (
                <p>允许访问所选连接的全部资源。</p>
              )}
              <p className="text-xs text-kb-fg-muted">授权后继续当前任务。以后可查询此范围，每次写入仍须单独确认。</p>
            </>
          )}
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="primary"
              busy={sending}
              disabled={
                busy ||
                sending ||
                !connection ||
                !connectionReady(connection) ||
                (github && !/^[a-z\d-]+\/[a-z\d_.-]+$/i.test(target))
              }
              onClick={() => void allow()}
            >
              授权并继续
            </Button>
            <Button size="sm" variant="ghost" disabled={busy || sending} onClick={onReject}>
              拒绝
            </Button>
          </div>
        </>
      )}
      {status !== 'pending' && (
        <p role="status">
          {status === 'executing' && <Spinner className="me-1.5 align-middle" />}
          {{
            applied: '已授权，原任务继续处理。',
            rejected: '已拒绝访问。',
            expired: '授权申请已过期。',
            cancelled: '授权申请已取消。',
            executing: '正在提交决定。',
          }[status] ?? '请刷新任务以查看结果。'}
        </p>
      )}
      {error && (
        <p role="alert">
          {error}{' '}
          {!loaded && (
            <Button size="sm" onClick={() => setReload(x => x + 1)}>
              重新读取
            </Button>
          )}
        </p>
      )}
    </Confirmation>
  );
}
