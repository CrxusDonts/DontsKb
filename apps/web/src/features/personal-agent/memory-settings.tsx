import { Button } from '@dontskb/ui/button';
import { Textarea } from '@dontskb/ui/textarea';
import { useEffect, useState } from 'react';
import { AgentSettingsSurface } from './agent-settings-surface';
import { definitelyRejected } from './operation-outcome';
import type { PersonalAgentApi } from './personal-agent-api';

type Memory = Awaited<ReturnType<PersonalAgentApi['memories']>>[number];
type Intent = {
  operationId: string;
  kind: 'save' | 'revoke' | 'settings' | 'clear';
  id?: string;
  revision: number;
  content?: string;
  enabled?: boolean;
  source?: string;
};
export function MemorySettingsPanel({
  api,
  scope,
  conversation,
  close,
  presentation = 'dialog',
}: {
  api: PersonalAgentApi;
  scope: string;
  conversation: string | null;
  close: () => void;
  presentation?: 'dialog' | 'page';
}) {
  const key = JSON.stringify(['dontskb:memory-intent:v1', scope]);
  const [rows, setRows] = useState<Memory[]>([]),
    [settings, setSettings] = useState({ enabled: false, revision: 1 });
  const [text, setText] = useState(''),
    [selected, setSelected] = useState<Memory | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [ready, setReady] = useState(false);
  const [pending, setPending] = useState<Intent | null>(() => {
    try {
      const x = localStorage.getItem(key);
      return x ? (JSON.parse(x) as Intent) : null;
    } catch {
      return null;
    }
  });
  async function load() {
    const [m, s] = await Promise.all([api.memories(), api.memorySettings()]);
    setRows(m);
    setSettings(s);
    setReady(true);
  }
  useEffect(() => {
    let active = true;
    void Promise.all([api.memories(), api.memorySettings()])
      .then(([m, s]) => {
        if (active) {
          setRows(m);
          setSettings(s);
          setReady(true);
        }
      })
      .catch(() => {
        if (active) setError('个人记忆尚未读取，请重试。');
      });
    return () => {
      active = false;
    };
  }, [api]);
  async function perform(intent: Intent) {
    setBusy(true);
    setError('');
    try {
      localStorage.setItem(key, JSON.stringify(intent));
      setPending(intent);
      if (intent.kind === 'save')
        await api.saveMemory(intent.operationId, intent.content ?? '', intent.source, intent.id, intent.revision);
      else if (intent.kind === 'revoke' && intent.id)
        await api.revokeMemory(intent.id, intent.operationId, intent.revision);
      else if (intent.kind === 'clear') await api.clearMemories(intent.operationId);
      else if (intent.kind === 'settings')
        await api.setMemorySettings(intent.operationId, intent.revision, !!intent.enabled);
      localStorage.removeItem(key);
      setPending(null);
      setSelected(null);
      setText('');
      await load();
    } catch (error) {
      if (definitelyRejected(error)) {
        localStorage.removeItem(key);
        setPending(null);
      }
      setError('操作结果未确认。原内容与操作号已保留，请按原操作核实重试；版本冲突时重新读取。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <AgentSettingsSurface
      title="个人记忆"
      presentation={presentation}
      close={close}
      className="personal-agent-settings personal-agent-screen m-0 flex h-dvh max-h-dvh w-screen max-w-none flex-col rounded-none sm:m-auto sm:h-auto sm:max-h-[90dvh] sm:max-w-2xl sm:rounded-xl"
    >
      <header className="flex items-center justify-between">
        <h2>个人记忆</h2>
        {presentation === 'dialog' ? <Button onClick={close}>关闭记忆</Button> : null}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto py-3">
        <p className="text-sm leading-7">
          只保存你主动确认的稳定偏好与事实。请勿保存密钥、密码或附件签名地址。更正和撤销后，下一次模型请求读取最新版本；已生成的回答仍保留在历史中。
        </p>
        <Button
          disabled={!ready || busy || !!pending}
          aria-pressed={settings.enabled}
          onClick={() =>
            void perform({
              operationId: crypto.randomUUID(),
              kind: 'settings',
              revision: settings.revision,
              enabled: !settings.enabled,
            })
          }
        >
          {settings.enabled ? '关闭长期记忆' : '启用长期记忆'}
        </Button>
        {rows.map(m => (
          <section key={m.id} className="my-3 rounded-lg border border-subtle p-3">
            <p className="whitespace-pre-wrap break-words text-sm leading-7">{m.content}</p>
            <p className="text-xs text-muted">
              修订 {m.revision} · {new Date(m.updatedAt).toLocaleString()}
              {m.sourceConversationId ? ' · 来源会话 ' + m.sourceConversationId : ''}
            </p>
            <div className="mt-2 flex gap-2">
              <Button
                disabled={busy || !!pending}
                onClick={() => {
                  setSelected(m);
                  setText(m.content);
                }}
              >
                纠正记忆
              </Button>
              <Button
                disabled={busy || !!pending}
                onClick={() =>
                  void perform({ operationId: crypto.randomUUID(), kind: 'revoke', id: m.id, revision: m.revision })
                }
              >
                撤销记忆
              </Button>
            </div>
          </section>
        ))}
        <label className="mt-3 block text-sm" htmlFor="agent-memory-content">
          {selected ? '纠正内容' : '新增记忆'}
        </label>
        <Textarea
          id="agent-memory-content"
          value={text}
          maxLength={1024}
          disabled={!!pending || busy}
          onChange={e => setText(e.target.value)}
        />
        <Button
          disabled={!ready || busy || !!pending || !text.trim()}
          onClick={() =>
            void perform({
              operationId: crypto.randomUUID(),
              kind: 'save',
              ...(selected ? { id: selected.id } : {}),
              revision: selected?.revision ?? 0,
              content: text,
              ...(!selected && conversation ? { source: conversation } : {}),
            })
          }
        >
          确认保存记忆
        </Button>
        {selected ? (
          <Button
            disabled={!!pending}
            onClick={() => {
              setSelected(null);
              setText('');
            }}
          >
            取消纠正
          </Button>
        ) : null}
        {rows.length ? (
          <Button
            disabled={busy || !!pending}
            onClick={() => void perform({ operationId: crypto.randomUUID(), kind: 'clear', revision: 0 })}
          >
            确认清空全部记忆
          </Button>
        ) : null}
        {pending ? (
          <Button disabled={busy} onClick={() => void perform(pending)}>
            按原操作核实重试
          </Button>
        ) : null}
        {error ? <p role="alert">{error}</p> : null}
      </div>
      <footer className="flex gap-2 border-t border-subtle pt-3">
        <Button disabled={busy} onClick={() => void load().catch(() => setError('读取失败，请重试。'))}>
          重新读取记忆
        </Button>
      </footer>
    </AgentSettingsSurface>
  );
}
