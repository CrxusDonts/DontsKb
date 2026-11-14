import { Button } from '@dontskb/ui/kit/button';
import { Switch } from '@dontskb/ui/kit/switch';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { useEffect, useState } from 'react';
import { SettingsRow } from '../../settings/settings-layout';
import { AgentSettingsSurface } from './agent-settings-surface';
import { definitelyRejected } from '../runtime/operation-outcome';
import type { PersonalAgentApi } from '../personal-agent-api';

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
  const editor = (
    <div className="space-y-2">
      {selected && (
        <label className="block text-[12px] text-kb-fg-muted" htmlFor="agent-memory-content">
          纠正内容
        </label>
      )}
      <Textarea
        id="agent-memory-content"
        value={text}
        maxLength={1024}
        disabled={!!pending || busy}
        onChange={e => setText(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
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
        {selected && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy || !!pending}
            onClick={() => {
              setSelected(null);
              setText('');
            }}
          >
            取消纠正
          </Button>
        )}
      </div>
    </div>
  );
  return (
    <AgentSettingsSurface title="长期记忆" presentation={presentation} close={close}>
      <SettingsRow
        label="长期记忆"
        description="只保存你主动确认的稳定偏好与事实。"
        control={
          <Switch
            aria-label="长期记忆"
            checked={settings.enabled}
            disabled={!ready || busy || !!pending}
            onCheckedChange={enabled =>
              void perform({ operationId: crypto.randomUUID(), kind: 'settings', revision: settings.revision, enabled })
            }
          />
        }
      />
      <SettingsRow
        label="记忆使用说明"
        description="请勿保存密钥、密码或附件签名地址。更正和撤销后，下一次模型请求读取最新版本；已生成的回答仍保留在历史中。"
      />
      {rows.map(m => (
        <SettingsRow
          key={m.id}
          label={m.content}
          description={`修订 ${m.revision} · ${new Date(m.updatedAt).toLocaleString()}${m.sourceConversationId ? ' · 来源会话 ' + m.sourceConversationId : ''}`}
          control={
            <div className="flex gap-1">
              <Button
                variant="ghost"
                size="sm"
                disabled={busy || !!pending}
                onClick={() => {
                  setSelected(m);
                  setText(m.content);
                }}
              >
                纠正
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-kb-danger"
                disabled={busy || !!pending}
                onClick={() =>
                  void perform({ operationId: crypto.randomUUID(), kind: 'revoke', id: m.id, revision: m.revision })
                }
              >
                撤销记忆
              </Button>
            </div>
          }
        >
          {selected?.id === m.id ? editor : null}
        </SettingsRow>
      ))}
      {!selected && (
        <SettingsRow label="新增记忆" htmlFor="agent-memory-content">
          {editor}
        </SettingsRow>
      )}
      <SettingsRow
        label="管理记忆"
        control={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => void load().catch(() => setError('读取失败，请重试。'))}
            >
              重新读取记忆
            </Button>
            {!!rows.length && (
              <Button
                variant="ghost"
                size="sm"
                className="text-kb-danger"
                disabled={busy || !!pending}
                onClick={() => void perform({ operationId: crypto.randomUUID(), kind: 'clear', revision: 0 })}
              >
                确认清空全部记忆
              </Button>
            )}
          </div>
        }
      >
        {pending && (
          <Button size="sm" disabled={busy} onClick={() => void perform(pending)}>
            按原操作核实重试
          </Button>
        )}
        {error && (
          <p role="alert" className="text-[12px] text-kb-danger">
            {error}
          </p>
        )}
      </SettingsRow>
    </AgentSettingsSurface>
  );
}
