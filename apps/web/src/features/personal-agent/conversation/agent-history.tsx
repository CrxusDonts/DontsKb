import { Spinner } from '@dontskb/ui/kit/spinner';
import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '../cuelark/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../cuelark/collapsible';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../cuelark/dropdown-menu';
import { Input } from '../cuelark/input';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { CalendarClock, ChevronRight, Plus, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getPlatform } from '../../../platform/runtime';

type Conversation = BackendComponents['schemas']['AgentConversation'];
export function AgentHistory({
  conversations,
  selectedId,
  onSelect,
  onLocate,
  onCreate,
  onSchedules,
  schedulesActive,
  now = new Date(),
  busy = false,
  loading = false,
  error = false,
  retry,
  scope,
  fullHistory = false,
  expandAll = false,
}: {
  conversations: Conversation[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onLocate?: ((id: string, target: Conversation['attention'][number]) => void) | undefined;
  onCreate: () => void;
  onSchedules?: (() => void) | undefined;
  schedulesActive?: boolean;
  now?: Date;
  busy?: boolean;
  loading?: boolean;
  error?: boolean;
  retry?: () => void;
  scope?: string;
  fullHistory?: boolean;
  expandAll?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [searchGroups, setSearchGroups] = useState<Record<number, boolean>>({});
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
    if (query || fullHistory || expandAll) {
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
    <nav
      aria-label="Agent 会话"
      className={cn(
        'cuelark-agent flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-1 text-[13px]',
        fullHistory && 'overscroll-contain px-4 pb-[max(1rem,env(safe-area-inset-bottom))]',
      )}
    >
      <Button
        variant="ghost"
        disabled={busy}
        className="h-8 w-full justify-start gap-2 rounded-kb-control border-0 bg-card px-2.5 text-[13px] font-medium text-foreground ring-1 ring-border hover:bg-accent"
        onClick={onCreate}
      >
        <span
          aria-hidden
          className="inline-flex size-5 shrink-0 items-center justify-center rounded-kb-menu-item bg-kb-subtle text-kb-fg-muted"
        >
          <Plus className="size-3.5" />
        </span>
        新对话
      </Button>
      {onSchedules && (
        <Button
          variant="ghost"
          aria-current={schedulesActive ? 'page' : undefined}
          className={cn(
            'h-8 justify-start gap-2 rounded-kb-control px-2.5 text-[13px]',
            schedulesActive && 'bg-kb-subtle',
          )}
          onClick={onSchedules}
        >
          <CalendarClock aria-hidden className="mx-0.5 size-4 text-kb-fg-muted" />
          定时任务
        </Button>
      )}
      {conversations.length > 0 && (
        <div className="relative my-1.5">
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
            className="h-8 rounded-kb-control border-0 bg-kb-subtle/80 pl-8 pr-7 text-xs shadow-none placeholder:text-kb-fg-faint focus-visible:bg-kb-surface focus-visible:shadow-kb-card"
          />
          {query && (
            <button
              type="button"
              aria-label="清空搜索词"
              onClick={() => {
                setQuery('');
                setSearchGroups({});
              }}
              className="absolute right-1.5 top-1/2 inline-flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-kb-fg-faint transition-colors hover:bg-kb-subtle hover:text-kb-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']"
            >
              <X aria-hidden className="size-3" />
            </button>
          )}
        </div>
      )}
      {groups.map((label, i) => {
        const entries = visible.filter(c => groupIndex(c) === i);
        const expanded = query || fullHistory || expandAll ? (searchGroups[i] ?? true) : !!preferences.open[i];
        return entries.length ? (
          <Collapsible key={label} asChild open={expanded} onOpenChange={() => toggleGroup(i)}>
            <section aria-label={label}>
              <CollapsibleTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={label}
                  className="mb-0.5 mt-2 h-6 w-full justify-start gap-1 rounded-kb-menu-item px-1.5 text-[11px] font-medium tracking-wide text-kb-fg-faint hover:bg-kb-hover hover:text-kb-fg-muted"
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
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="space-y-0.5">
                  {entries.map(c => (
                    <div
                      key={c.id}
                      className={cn(
                        'flex min-w-0 items-center gap-1 rounded-kb-menu-item pr-1 transition-colors duration-(--kb-dur-fast)',
                        selectedId === c.id ? 'bg-kb-subtle' : 'hover:bg-kb-hover',
                      )}
                    >
                      <Button
                        variant="ghost"
                        className={cn(
                          'h-8 min-w-0 flex-1 justify-start rounded-kb-menu-item px-2.5 text-[13px] hover:bg-transparent',
                          fullHistory && 'min-h-11',
                          selectedId === c.id ? 'font-medium text-kb-fg' : 'font-normal text-kb-fg/90',
                        )}
                        aria-current={selectedId === c.id ? 'page' : undefined}
                        onClick={() => onSelect(c.id)}
                      >
                        <span className="min-w-0 flex-1 truncate text-left">{c.title}</span>
                      </Button>
                      {onLocate &&
                        (['task', 'approval'] as const).map(kind => (
                          <AttentionHint
                            key={kind}
                            targets={(c.attention ?? []).filter(a => a.kind === kind)}
                            kind={kind}
                            onLocate={target => onLocate(c.id, target)}
                          />
                        ))}
                    </div>
                  ))}
                </div>
              </CollapsibleContent>
            </section>
          </Collapsible>
        ) : null;
      })}
      {loading ? (
        <div role="status" aria-busy="true" className="space-y-2 px-1.5 py-2 text-xs text-kb-fg-muted">
          <p className="sr-only m-0">正在读取会话…</p>
          <div aria-hidden className="space-y-1.5">
            <Skeleton className="h-7 w-full rounded-[9px] bg-kb-surface/65 [[data-theme=dark]_&]:bg-kb-surface/35" />
            <Skeleton className="h-7 w-4/5 rounded-[9px] bg-kb-surface/55 [[data-theme=dark]_&]:bg-kb-surface/25" />
            <Skeleton className="h-7 w-11/12 rounded-[9px] bg-kb-surface/45 [[data-theme=dark]_&]:bg-kb-surface/20" />
            <Skeleton className="h-7 w-3/4 rounded-[9px] bg-kb-surface/40 [[data-theme=dark]_&]:bg-kb-surface/20" />
          </div>
        </div>
      ) : error ? (
        <div role="alert" className="space-y-1.5 px-3 py-2 text-xs text-kb-fg-muted">
          <p className="m-0">会话暂时无法读取</p>
          <Button size="sm" variant="secondary" onClick={retry}>
            重试读取会话
          </Button>
        </div>
      ) : !visible.length ? (
        <div className="px-2.5 py-2 text-xs text-kb-fg-muted">
          <p className="m-0">{!conversations.length ? '还没有会话' : query ? '没有找到相关会话' : '还没有会话'}</p>
          {conversations.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="mt-1.5"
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
  const waiting = targets.filter(target => target.status === 'queued').length;
  const queued = kind === 'task' && waiting === targets.length;
  const mixed = kind === 'task' && waiting > 0 && !queued;
  const label =
    kind === 'approval'
      ? `${targets.length} 项待你确认`
      : mixed
        ? `${targets.length - waiting} 项处理中，${waiting} 项排队中`
        : queued
          ? `${waiting} 项排队中`
          : targets.length === 1
            ? '有任务正在处理'
            : `${targets.length} 项处理中`;
  const shortLabel =
    kind === 'approval'
      ? targets.length === 1
        ? '待确认'
        : `${targets.length} 待确认`
      : waiting > 0
        ? queued && waiting === 1
          ? '排队'
          : `${waiting} 排队`
        : targets.length === 1
          ? '处理中'
          : `${targets.length} 处理中`;
  const style = cn(
    'h-5 shrink-0 justify-center gap-1 rounded-full px-1.5 text-[10.5px] font-medium pointer-coarse:min-h-8',
    kind === 'approval'
      ? 'bg-kb-warning-tint text-kb-warning hover:bg-kb-warning-tint/80'
      : queued
        ? 'bg-kb-subtle text-kb-fg-muted hover:bg-kb-subtle/80'
        : 'bg-kb-accent-soft text-kb-accent-fg hover:bg-kb-accent-soft/80',
  );
  const dot =
    kind === 'task' && !queued ? (
      <Spinner />
    ) : (
      <span
        aria-hidden
        className={cn('size-1.5 shrink-0 rounded-full', kind === 'approval' ? 'bg-kb-warning' : 'bg-kb-fg-faint')}
      />
    );
  if (targets.length === 1)
    return (
      <Button
        variant="ghost"
        size="sm"
        aria-label={label}
        title={label}
        className={style}
        onClick={() => onLocate(targets[0]!)}
      >
        {dot}
        <span>{shortLabel}</span>
      </Button>
    );
  return (
    <DropdownMenu
      onOpenChange={open => {
        if (open) navigating.current = false;
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={label} title={label} className={style}>
          {dot}
          <span>{shortLabel}</span>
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
