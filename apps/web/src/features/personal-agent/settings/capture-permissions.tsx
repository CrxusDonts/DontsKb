import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { type ReactNode, useEffect, useState } from 'react';
import { SettingsRow } from '../../settings/settings-layout';
import { AgentSettingsSurface } from './agent-settings-surface';
import { definitelyRejected } from '../runtime/operation-outcome';
import type { PersonalAgentApi } from '../personal-agent-api';
export function CapturePermissions({
  api,
  conversation,
  scope,
  close,
  presentation = 'dialog',
  titleControl,
  emptyState,
}: {
  api: PersonalAgentApi;
  conversation: string | undefined;
  scope: string;
  close: () => void;
  presentation?: 'dialog' | 'page';
  titleControl?: ReactNode;
  emptyState?: ReactNode;
}) {
  return (
    <AgentSettingsSurface title="收集授权" presentation={presentation} close={close} titleControl={titleControl}>
      <SettingsRow
        label="新建收集条目授权"
        description="仅允许此设备、此会话接下来一小时内受理的任务，新建未发布的纯文字条目。不会修改已有内容、创建链接或附加文件。随时可撤销，其他设备不继承授权。"
      />
      {conversation ? (
        <CapturePermissionControls
          key={JSON.stringify([scope, conversation])}
          api={api}
          scope={scope}
          conversation={conversation}
        />
      ) : (
        <div className="px-3.5 py-2.75 text-[12px] text-kb-fg-muted">{emptyState ?? '选择会话后管理收集授权。'}</div>
      )}
    </AgentSettingsSurface>
  );
}

function CapturePermissionControls({
  api,
  conversation,
  scope,
}: {
  api: PersonalAgentApi;
  conversation: string;
  scope: string;
}) {
  const [grants, setGrants] = useState<Awaited<ReturnType<PersonalAgentApi['captureGrants']>>>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const key = JSON.stringify(['dontskb:capture-grant:v1', scope, conversation]);
  async function load() {
    if (conversation) setGrants(await api.captureGrants(conversation));
  }
  useEffect(() => {
    let active = true;
    void api
      .captureGrants(conversation)
      .then(g => {
        if (active) setGrants(g);
      })
      .catch(() => {
        if (active) setError('授权未能读取，请重试。');
      });
    return () => {
      active = false;
    };
  }, [api, conversation]);
  async function grant() {
    setBusy(true);
    setError('');
    try {
      const operation = localStorage.getItem(key) ?? crypto.randomUUID();
      localStorage.setItem(key, operation);
      await api.grantCapture(conversation, operation, 3600);
      localStorage.removeItem(key);
      await load();
    } catch (e) {
      if (definitelyRejected(e)) localStorage.removeItem(key);
      setError(
        definitelyRejected(e) ? '服务器已拒绝原授权，请重新读取后发起新授权。' : '授权结果待核实，重试沿用原操作。',
      );
    } finally {
      setBusy(false);
    }
  }
  async function revoke(id: string) {
    setBusy(true);
    setError('');
    try {
      await api.revokeCaptureGrant(id);
      await load();
    } catch {
      setError('撤销尚未确认，请重新读取后重试。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {grants.map(g => (
        <SettingsRow
          key={g.id}
          label={g.currentDevice ? '此设备' : '其他设备'}
          description={`到期 ${new Date(g.expiresAt).toLocaleString()}`}
          control={
            <div className="flex items-center gap-2">
              <Badge tone={g.revokedAt || new Date(g.expiresAt).getTime() <= Date.now() ? 'neutral' : 'success'}>
                {g.revokedAt
                  ? '已撤销'
                  : new Date(g.expiresAt).getTime() <= Date.now()
                    ? '已过期'
                    : '已授权新建文字条目'}
              </Badge>
              {!g.revokedAt && new Date(g.expiresAt).getTime() > Date.now() && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-kb-danger"
                  disabled={busy}
                  onClick={() => void revoke(g.id)}
                >
                  撤销授权
                </Button>
              )}
            </div>
          }
        />
      ))}
      <SettingsRow
        label="管理授权"
        control={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => void grant()}>
              授权此设备一小时
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => void load().catch(() => setError('读取失败，请重试。'))}
            >
              重新读取
            </Button>
          </div>
        }
      >
        {error && (
          <p role="alert" className="m-0 text-[12px] text-kb-danger">
            {error}
          </p>
        )}
      </SettingsRow>
    </>
  );
}
