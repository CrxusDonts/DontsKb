import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Input } from '@dontskb/ui/kit/input';
import { ChevronRight, Plus, Search } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { getPlatform } from '../../../platform/runtime';

type Conversation = BackendComponents['schemas']['AgentConversation'];
export function AgentHistory({
  conversations,
  selectedId,
  onSelect,
  onLocate,
  onCreate,
  now = new Date(),
  busy = false,
  loading = false,
  error = false,
  retry,
  scope,
}: {
  conversations: Conversation[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onLocate: (id: string, target: Conversation['attention'][number]) => void;
  onCreate: () => void;
  now?: Date;
  busy?: boolean;
  loading?: boolean;
  error?: boolean;
  retry?: () => void;
  scope?: string;
}) {
  const [query, setQuery] = useState('');
  const [searchGroups, setSearchGroups] = useState<Record<number, boolean>>({});
  const contentId = useId();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = (offset: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset).getTime();
  const groups = ['今天', '昨天', '过去 7 天', '更早'];
  const visible = conversations
    .filter(c => c.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const groupIndex = (c: Conversation) => {
    const time = Date.parse(c.updatedAt);
    return time >= day(0) ? 0 : time >= day(1) ? 1 : time >= day(6) ? 2 : 3;
  };
  const selected = conversations.find(c => c.id === selectedId);
  const selectedGroup = selected ? groupIndex(selected) : null;
  const storageKey = scope ? JSON.stringify(['dontskb:agent-history:groups', scope]) : null;
  const [preferences, setPreferences] = useState(() => ({ storageKey, open: readGroups(storageKey) }));
  if (preferences.storageKey !== storageKey) {
    setPreferences({ storageKey, open: readGroups(storageKey) });
  }
  useEffect(() => {
    if (selectedGroup !== null)
      setPreferences(previous => ({ ...previous, open: { ...previous.open, [selectedGroup]: true } }));
  }, [storageKey, selectedId, selectedGroup]);
  function toggleGroup(index: number) {
    if (query) {
      setSearchGroups(previous => ({ ...previous, [index]: !(previous[index] ?? true) }));
      return;
    }
    const open = { ...preferences.open, [index]: !preferences.open[index] };
    setPreferences({ storageKey, open });
    if (storageKey) {
      try {
        getPlatform().storage.setItem(storageKey, JSON.stringify(open));
      } catch {
        // 折叠偏好写入失败时仍保留本次页面内的选择。
      }
    }
  }
  return (
    <nav aria-label="Agent 会话" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-1 text-[13px]">
      <Button variant="ghost" disabled={busy} className="w-full justify-start bg-kb-surface/55" onClick={onCreate}>
        <Plus aria-hidden />
        新对话
      </Button>
      {conversations.length > 0 && (
        <div className="relative my-2">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-kb-fg-faint"
          />
          <Input
            type="search"
            aria-label="搜索会话"
            placeholder="搜索会话"
            value={query}
            onChange={e => {
              setQuery(e.target.value);
              setSearchGroups({});
            }}
            className="h-8 rounded-kb-control border-kb-line bg-kb-subtle/60 pl-8 text-xs"
          />
        </div>
      )}
      {groups.map((label, i) => {
        const entries = visible.filter(c => groupIndex(c) === i);
        const expanded = query ? (searchGroups[i] ?? true) : !!preferences.open[i];
        return entries.length ? (
          <section key={label} aria-label={label}>
            <Button
              variant="ghost"
              size="sm"
              aria-label={label}
              aria-expanded={expanded}
              aria-controls={`${contentId}-${i}`}
              onClick={() => toggleGroup(i)}
              className="mb-1 mt-2 w-full justify-start gap-1 px-1.5 text-xs font-normal text-kb-fg-muted"
            >
              <ChevronRight
                aria-hidden
                className={cn(
                  'size-3 transition-transform duration-150 motion-reduce:transition-none',
                  expanded && 'rotate-90',
                )}
              />
              {label}
              <span aria-hidden className="ml-auto pr-1 text-[11px] tabular-nums">
                {entries.length}
              </span>
            </Button>
            <div id={`${contentId}-${i}`} hidden={!expanded}>
              {entries.map(c => (
                <div key={c.id} className={cn('rounded-kb-control', selectedId === c.id && 'bg-kb-surface/90')}>
                  <Button
                    variant="ghost"
                    className={cn('w-full justify-start px-2 font-normal', selectedId === c.id && 'font-semibold')}
                    aria-current={selectedId === c.id ? 'page' : undefined}
                    onClick={() => onSelect(c.id)}
                  >
                    <span className="min-w-0 flex-1 truncate text-left">{c.title}</span>
                  </Button>
                  {(['task', 'approval'] as const).map(kind => (
                    <AttentionHint
                      key={kind}
                      targets={c.attention.filter(a => a.kind === kind)}
                      kind={kind}
                      onLocate={target => onLocate(c.id, target)}
                    />
                  ))}
                </div>
              ))}
            </div>
          </section>
        ) : null;
      })}
      {loading ? (
        <p role="status" className="px-3 py-2 text-xs text-kb-fg-muted">
          正在读取会话…
        </p>
      ) : error ? (
        <div role="alert" className="space-y-1.5 px-3 py-2 text-xs text-kb-fg-muted">
          <p className="m-0">会话暂时无法读取</p>
          <Button size="sm" variant="secondary" onClick={retry}>
            重试读取会话
          </Button>
        </div>
      ) : !visible.length ? (
        <div className="p-2 text-xs text-kb-fg-muted">
          <p>{!conversations.length ? '还没有会话' : query ? '没有找到相关会话' : '还没有会话'}</p>
          {conversations.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setQuery('');
              }}
            >
              清除搜索
            </Button>
          )}
        </div>
      ) : null}
    </nav>
  );
}

function readGroups(key: string | null): Record<number, boolean> {
  const defaults = { 0: true, 1: false, 2: false, 3: false };
  if (!key) return defaults;
  try {
    const saved: unknown = JSON.parse(getPlatform().storage.getItem(key) ?? 'null');
    if (saved && typeof saved === 'object')
      for (const index of [0, 1, 2, 3] as const) {
        const value = (saved as Record<number, unknown>)[index];
        if (typeof value === 'boolean') defaults[index] = value;
      }
  } catch {
    return defaults;
  }
  return defaults;
}

type Attention = Conversation['attention'][number];
function AttentionHint({
  targets,
  kind,
  onLocate,
}: {
  targets: Attention[];
  kind: Attention['kind'];
  onLocate: (target: Attention) => void;
}) {
  const navigating = useRef(false);
  if (!targets.length) return null;
  const queued = kind === 'task' && targets.every(target => target.status === 'queued');
  const label =
    kind === 'approval'
      ? `${targets.length} 项待你确认`
      : queued
        ? `${targets.length} 项排队中`
        : targets.length === 1
          ? '有任务正在处理'
          : `${targets.length} 项处理中`;
  const style = cn(
    'mx-2 mb-1 h-auto min-h-7 justify-start px-1 py-1 text-xs font-normal',
    kind === 'approval' ? 'text-kb-primary' : 'text-kb-fg-muted',
  );
  if (targets.length === 1)
    return (
      <Button variant="ghost" size="sm" className={style} onClick={() => onLocate(targets[0]!)}>
        {label}
      </Button>
    );
  return (
    <DropdownMenu
      onOpenChange={open => {
        if (open) navigating.current = false;
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className={style}>
          {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-w-72"
        onCloseAutoFocus={event => {
          if (navigating.current) event.preventDefault();
        }}
      >
        {targets.map(target => (
          <DropdownMenuItem
            key={target.proposalId ?? target.taskId}
            onSelect={() => {
              navigating.current = true;
              onLocate(target);
            }}
          >
            <span className="min-w-0 truncate">{target.title}</span>
            <span className="ml-auto shrink-0 text-xs text-kb-fg-muted">
              {target.kind === 'approval'
                ? '待你确认'
                : target.status === 'queued'
                  ? '排队中'
                  : target.status === 'stopping'
                    ? '正在停止'
                    : '处理中'}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
