import { BackendApiError } from '@dontskb/api-client';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Input } from '@dontskb/ui/kit/input';
import { Switch } from '@dontskb/ui/kit/switch';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SettingsListSkeleton } from '../../../ui/settings-list-skeleton';
import { embeddingStatusBadge, formatMemoryEmbeddingSummary } from '../../settings/model-embedding-row';
import { SettingsRow } from '../../settings/settings-layout';
import { AgentInternalLink } from '../navigation';
import type { AgentEmbeddingSettings, PersonalAgentApi } from '../personal-agent-api';
import { definitelyRejected } from '../runtime/operation-outcome';
import { AgentSettingsSurface } from './agent-settings-surface';

const MEMORY_CAPACITY_LIMIT = 500;

type Memory = Awaited<ReturnType<PersonalAgentApi['memories']>>[number];
type Intent = {
  operationId: string;
  kind: 'correct' | 'revoke' | 'settings' | 'clear';
  id?: string;
  revision: number;
  content?: string;
  enabled?: boolean;
};

function matchesMemoryQuery(memory: Memory, query: string): boolean {
  const normalized = query.trim().normalize('NFKC').toLocaleLowerCase();
  if (!normalized) return true;
  const topic = (memory as { topic?: string | null }).topic ?? '';
  const corpus = `${topic} ${memory.scope ?? ''} ${memory.content}`.normalize('NFKC').toLocaleLowerCase();
  return normalized.split(/\s+/).every(term => corpus.includes(term));
}

export function MemorySettingsPanel({
  api,
  scope,
  isActive = true,
  onOpenModelSettings,
}: {
  api: PersonalAgentApi;
  scope: string;
  isActive?: boolean | undefined;
  onOpenModelSettings?: (() => void) | undefined;
}) {
  const key = JSON.stringify(['dontskb:memory-intent:v2', scope]);
  const [rows, setRows] = useState<Memory[]>([]),
    [settings, setSettings] = useState({ enabled: true, revision: 1 });
  const [embedding, setEmbedding] = useState<AgentEmbeddingSettings | null>(null);
  const [embeddingError, setEmbeddingError] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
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
  const hasEmbeddingApi = typeof api.embeddingSettings === 'function';
  useEffect(() => {
    if (!hasEmbeddingApi || !isActive) return;
    const controller = new AbortController();
    let active = true;
    void api
      .embeddingSettings(controller.signal)
      .then(data => {
        if (!active || controller.signal.aborted) return;
        setEmbedding(data);
        setEmbeddingError(false);
      })
      .catch(() => {
        if (!active || controller.signal.aborted) return;
        setEmbeddingError(true);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [api, hasEmbeddingApi, isActive]);
  const trimmedSearch = searchQuery.trim();
  const filteredRows = useMemo(
    () => (trimmedSearch ? rows.filter(row => matchesMemoryQuery(row, trimmedSearch)) : rows),
    [rows, trimmedSearch],
  );
  const embeddingBadge = embedding ? embeddingStatusBadge(embedding.status.state) : null;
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
      {(hasEmbeddingApi || onOpenModelSettings) && (
        <SettingsRow
          label="语义检索"
          description={
            embedding
              ? formatMemoryEmbeddingSummary(embedding)
              : embeddingError
                ? '暂未能读取语义检索状态'
                : '正在读取语义检索状态…'
          }
          control={
            <div className="flex flex-wrap items-center gap-2">
              {embeddingBadge && <Badge tone={embeddingBadge.tone}>{embeddingBadge.label}</Badge>}
              {onOpenModelSettings && (
                <Button type="button" variant="ghost" size="sm" onClick={onOpenModelSettings}>
                  前往模型服务 →
                </Button>
              )}
            </div>
          }
        />
      )}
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
      {ready && (
        <div
          data-settings-row=""
          className="relative flex flex-wrap items-center justify-between gap-2.5 px-[18px] py-3 after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-[18px] after:h-[0.5px] after:bg-kb-hairline last:after:hidden"
        >
          <div className="relative min-w-[200px] flex-1">
            <Search
              size={14}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-kb-ink-3"
            />
            <Input
              type="search"
              aria-label="搜索记忆"
              value={searchQuery}
              placeholder="搜索记忆主题、场景或内容…"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="h-8 rounded-full border-[0.5px] border-kb-field-border bg-kb-well/65 pl-8 pr-7 text-[12.5px] shadow-none"
              onChange={event => setSearchQuery(event.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="清空记忆搜索"
                onClick={() => setSearchQuery('')}
                className="absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-kb-ink-3 transition-colors hover:bg-kb-well hover:text-kb-ink focus-visible:ring-[3px] focus-visible:ring-kb-ring focus-visible:outline-hidden"
              >
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </div>
          <span className="shrink-0 text-[12px] tabular-nums text-kb-ink-2">
            {trimmedSearch
              ? `筛选结果 ${filteredRows.length} / 总计 ${rows.length} / ${MEMORY_CAPACITY_LIMIT} 条`
              : `${rows.length} / ${MEMORY_CAPACITY_LIMIT} 条`}
          </span>
        </div>
      )}
      {ready && !rows.length && (
        <SettingsRow label="还没有记忆" description="直接在聊天里告诉 Agent，例如“以后写周报时先列风险”。" />
      )}
      {ready && rows.length > 0 && filteredRows.length === 0 && (
        <SettingsRow
          label="未找到匹配的记忆"
          description="试试更换关键词或清空搜索条件。"
          control={
            <Button type="button" variant="ghost" size="sm" onClick={() => setSearchQuery('')}>
              清空搜索
            </Button>
          }
        />
      )}
      {filteredRows.map(m => (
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
