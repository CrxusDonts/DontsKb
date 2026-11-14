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
import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';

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
}) {
  const [query, setQuery] = useState('');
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
  return (
    <nav aria-label="Agent 会话" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-1 text-[13px]">
      <Button variant="ghost" disabled={busy} className="w-full justify-start bg-kb-surface/55" onClick={onCreate}>
        <Plus aria-hidden />
        新对话
      </Button>
      {conversations.length > 0 && (
        <>
          <Input
            type="search"
            aria-label="搜索会话"
            placeholder="搜索会话"
            value={query}
            onChange={e => setQuery(e.target.value)}
            className="my-2"
          />
        </>
      )}
      {groups.map((label, i) => {
        const entries = visible.filter(c => groupIndex(c) === i);
        return entries.length ? (
          <section key={label} aria-label={label}>
            <p className="mb-1 mt-3 px-2 text-xs text-kb-fg-muted">{label}</p>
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
          </section>
        ) : null;
      })}
      {loading ? (
        <p role="status">正在读取会话…</p>
      ) : error ? (
        <div role="alert">
          <p>会话暂时无法读取</p>
          <Button size="sm" onClick={retry}>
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
