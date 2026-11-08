import { Button } from '@dontskb/ui/button';
import { useEffect, useState } from 'react';
import { AgentSettingsSurface } from './agent-settings-surface';
import { definitelyRejected } from './operation-outcome';
import type { PersonalAgentApi } from './personal-agent-api';
export function CapturePermissions({
  api,
  conversation,
  scope,
  close,
  presentation = 'dialog',
}: {
  api: PersonalAgentApi;
  conversation: string;
  scope: string;
  close: () => void;
  presentation?: 'dialog' | 'page';
}) {
  const [grants, setGrants] = useState<Awaited<ReturnType<PersonalAgentApi['captureGrants']>>>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const key = JSON.stringify(['dontskb:capture-grant:v1', scope, conversation]);
  async function load() {
    setGrants(await api.captureGrants(conversation));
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
    <AgentSettingsSurface
      title="收集授权"
      presentation={presentation}
      close={close}
      className="flex max-h-[90dvh] flex-col"
    >
      <h2>新建收集条目授权</h2>
      <p className="text-sm leading-7">
        仅允许此设备、此会话接下来一小时内受理的任务，新建未发布的纯文字条目。不会修改已有内容、创建链接或附加文件。随时可撤销，其他设备不继承授权。
      </p>
      <div className="min-h-0 overflow-y-auto">
        {grants.map(g => (
          <div key={g.id} className="my-3 rounded-lg border border-subtle p-3 text-sm">
            <p>
              {g.currentDevice ? '此设备' : '其他设备'} · 到期 {new Date(g.expiresAt).toLocaleString()}
            </p>
            <p>
              {g.revokedAt ? '已撤销' : new Date(g.expiresAt).getTime() <= Date.now() ? '已过期' : '已授权新建文字条目'}
            </p>
            {!g.revokedAt && new Date(g.expiresAt).getTime() > Date.now() ? (
              <Button disabled={busy} onClick={() => void revoke(g.id)}>
                撤销授权
              </Button>
            ) : null}
          </div>
        ))}
      </div>
      {error ? <p role="alert">{error}</p> : null}
      <footer className="mt-4 flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void grant()}>
          授权此设备一小时
        </Button>
        <Button disabled={busy} onClick={() => void load().catch(() => setError('读取失败，请重试。'))}>
          重新读取
        </Button>
        {presentation === 'dialog' ? <Button onClick={close}>关闭</Button> : null}
      </footer>
    </AgentSettingsSurface>
  );
}
