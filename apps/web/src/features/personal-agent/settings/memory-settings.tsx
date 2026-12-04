import { BackendApiError } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Switch } from '@dontskb/ui/kit/switch';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { useEffect, useRef, useState } from 'react';
import { SettingsListSkeleton } from '../../../ui/settings-list-skeleton';
import { SettingsRow } from '../../settings/settings-layout';
import { AgentInternalLink } from '../navigation';
import type { PersonalAgentApi } from '../personal-agent-api';
import { definitelyRejected } from '../runtime/operation-outcome';
import { AgentSettingsSurface } from './agent-settings-surface';

type Memory = Awaited<ReturnType<PersonalAgentApi['memories']>>[number];
type Intent = {
  operationId: string;
  kind: 'correct' | 'revoke' | 'settings' | 'clear';
  id?: string;
  revision: number;
  content?: string;
  enabled?: boolean;
};
export function MemorySettingsPanel({ api, scope }: { api: PersonalAgentApi; scope: string }) {
  const key = JSON.stringify(['dontskb:memory-intent:v2', scope]);
  const [rows, setRows] = useState<Memory[]>([]),
    [settings, setSettings] = useState({ enabled: true, revision: 1 });
  const [text, setText] = useState(''),
    [selected, setSelected] = useState<Memory | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [ready, setReady] = useState(false);
  const [editing, setEditing] = useState(false),
    [confirmClear, setConfirmClear] = useState(false),
    [conflict, setConflict] = useState(false);
  const [remove, setRemove] = useState<Memory | null>(null);
  const [pending, setPending] = useState<Intent | null>(() => {
    try {
      const x = localStorage.getItem(key);
      return x ? (JSON.parse(x) as Intent) : null;
    } catch {
      return null;
    }
  });
  const mounted = useRef(true);
  const focusCorrection = useRef(false);
  const correctionInput = useRef<HTMLTextAreaElement>(null);
  function clearIntent(operationId: string) {
    const saved = localStorage.getItem(key);
    if (saved && (JSON.parse(saved) as Intent).operationId === operationId) localStorage.removeItem(key);
  }
  async function load() {
    const [m, s] = await Promise.all([api.memories(), api.memorySettings()]);
    if (!mounted.current) return;
    setRows(m);
    setSettings(s);
    setSelected(previous => (previous ? (m.find(row => row.id === previous.id) ?? previous) : null));
    setReady(true);
  }
  useEffect(() => {
    let active = true;
    mounted.current = true;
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
      mounted.current = false;
    };
  }, [api]);
  async function perform(intent: Intent) {
    if (busy || (pending && pending.operationId !== intent.operationId)) return;
    setBusy(true);
    setError('');
    try {
      localStorage.setItem(key, JSON.stringify(intent));
      setPending(intent);
      if (intent.kind === 'correct' && intent.id)
        await api.correctMemory(intent.id, intent.revision, intent.content ?? '', intent.operationId);
      else if (intent.kind === 'revoke' && intent.id)
        await api.revokeMemory(intent.id, intent.operationId, intent.revision);
      else if (intent.kind === 'clear') await api.clearMemories(intent.operationId);
      else if (intent.kind === 'settings')
        await api.setMemorySettings(intent.operationId, intent.revision, !!intent.enabled);
      clearIntent(intent.operationId);
      if (!mounted.current) return;
      setPending(null);
      setSelected(null);
      setText('');
      setEditing(false);
      setConfirmClear(false);
      setRemove(null);
      try {
        await load();
      } catch {
        setError('记忆已保存，但列表未能更新。');
      }
    } catch (error) {
      if (definitelyRejected(error)) {
        clearIntent(intent.operationId);
        if (mounted.current) setPending(null);
      }
      if (!mounted.current) return;
      if (error instanceof BackendApiError && error.status === 409) {
        setConflict(true);
        setError('记忆已变化，草稿已保留。');
      } else setError(definitelyRejected(error) ? '操作未完成，请重试。' : '操作结果尚未确认。');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  const editor = selected && (
    <div className="space-y-2">
      <label className="block text-[12px] text-kb-fg-muted" htmlFor="agent-memory-content">
        纠正内容
      </label>
      <Textarea
        ref={correctionInput}
        id="agent-memory-content"
        autoFocus
        value={text}
        maxLength={1024}
        disabled={!!pending || busy}
        onChange={e => setText(e.target.value)}
      />
      <p className="text-xs text-kb-fg-muted">请勿保存密码或密钥等敏感信息。</p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={!ready || busy || !!pending || !text.trim()}
          onClick={() =>
            void perform({
              operationId: crypto.randomUUID(),
              kind: 'correct',
              id: selected.id,
              revision: selected.revision,
              content: text,
            })
          }
        >
          确认保存记忆
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy || !!pending}
          onClick={() => {
            setSelected(null);
            setText('');
            setEditing(false);
          }}
        >
          取消纠正
        </Button>
      </div>
    </div>
  );
  return (
    <AgentSettingsSurface
      title="长期记忆"
      description="Agent 可在聊天中记住你的长期偏好，并在你询问往事时查找以前的任务。"
    >
      <SettingsRow
        label="启用长期记忆"
        control={
          <div className="flex items-center gap-2">
            <Switch
              aria-label="长期记忆"
              checked={settings.enabled}
              disabled={!ready || busy || !!pending}
              onCheckedChange={enabled =>
                void perform({
                  operationId: crypto.randomUUID(),
                  kind: 'settings',
                  revision: settings.revision,
                  enabled,
                })
              }
            />
            {ready && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" aria-label="更多记忆操作">
                    更多
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem disabled={busy || !!pending} onSelect={() => setConfirmClear(true)}>
                    清空全部
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        }
      />
      {!ready && !error && <SettingsListSkeleton label="正在读取记忆" />}
      {!ready && error && (
        <SettingsRow
          label={error}
          control={
            <Button
              size="sm"
              onClick={() => {
                setError('');
                void load().catch(() => setError('个人记忆尚未读取，请重试。'));
              }}
            >
              重试
            </Button>
          }
        />
      )}
      {ready && !rows.length && (
        <SettingsRow label="还没有记忆" description="直接在聊天里告诉 Agent，例如“以后写周报时先列风险”。" />
      )}
      {rows.map(m => (
        <SettingsRow
          key={m.id}
          label={m.content}
          {...(m.scope ? { description: `适用于${m.scope}` } : {})}
          control={
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" aria-label={`管理记忆 ${m.content}`} disabled={busy || !!pending}>
                  更多
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                onCloseAutoFocus={event => {
                  if (focusCorrection.current) {
                    event.preventDefault();
                    focusCorrection.current = false;
                    correctionInput.current?.focus();
                  }
                }}
              >
                <DropdownMenuItem
                  onSelect={() => {
                    focusCorrection.current = true;
                    setSelected(m);
                    setText(m.content);
                    setEditing(true);
                  }}
                >
                  纠正
                </DropdownMenuItem>
                <DropdownMenuItem tone="danger" onSelect={() => setRemove(m)}>
                  撤销记忆
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          }
        >
          {m.sourceConversationId && (
            <AgentInternalLink
              className="text-xs text-kb-fg-muted underline"
              href={`/agent?${new URLSearchParams({ c: m.sourceConversationId, ...(m.sourceTaskId ? { task: m.sourceTaskId } : {}) })}`}
            >
              查看来源对话
            </AgentInternalLink>
          )}
          {editing && selected?.id === m.id ? editor : null}
          {remove?.id === m.id && (
            <div className="space-y-2 text-xs text-kb-fg-muted">
              <p className="m-0">之后的对话将不再使用这条记忆，历史回答保留。</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busy || !!pending}
                  onClick={() =>
                    void perform({ operationId: crypto.randomUUID(), kind: 'revoke', id: m.id, revision: m.revision })
                  }
                >
                  确认撤销记忆
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setRemove(null)}>
                  取消
                </Button>
              </div>
            </div>
          )}
        </SettingsRow>
      ))}
      {confirmClear && (
        <SettingsRow
          label={rows.length ? `清空全部 ${rows.length} 条记忆？` : '清除尚未生效的偏好观察？'}
          description="同时清除尚未生效的偏好观察，历史回答保留。"
          control={
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="danger"
                disabled={busy || !!pending}
                onClick={() => void perform({ operationId: crypto.randomUUID(), kind: 'clear', revision: 0 })}
              >
                确认清空全部记忆
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmClear(false)}>
                取消
              </Button>
            </div>
          }
        />
      )}
      {(pending || (ready && error)) && (
        <SettingsRow
          label={error || '操作结果尚未确认'}
          control={
            pending ? (
              <Button size="sm" disabled={busy} onClick={() => void perform(pending)}>
                按原操作核实重试
              </Button>
            ) : conflict ? (
              <Button
                size="sm"
                onClick={() =>
                  void load()
                    .then(() => {
                      setConflict(false);
                      setError('');
                    })
                    .catch(() => setError('读取失败，请重试。'))
                }
              >
                载入最新内容
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() =>
                  void load()
                    .then(() => setError(''))
                    .catch(() => setError('读取失败，请重试。'))
                }
              >
                重试
              </Button>
            )
          }
        />
      )}
    </AgentSettingsSurface>
  );
}
