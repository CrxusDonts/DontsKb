import type { BackendComponents } from '@dontskb/api-client';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Input } from '@dontskb/ui/kit/input';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { type ConversationFilter, matchesConversationFilter } from './conversation-filter';

type Conversation = BackendComponents['schemas']['AgentConversation'];
export function AgentHistory({
  conversations,
  selectedId,
  onSelect,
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
  onCreate: () => void;
  now?: Date;
  busy?: boolean;
  loading?: boolean;
  error?: boolean;
  retry?: () => void;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ConversationFilter>('all');
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = (offset: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset).getTime();
  const groups = ['今天', '昨天', '过去 7 天', '更早'];
  const visible = conversations
    .filter(
      c => c.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()) && matchesConversationFilter(c, filter),
    )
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
          <div role="group" aria-label="筛选会话" className="flex flex-wrap gap-1">
            {(
              [
                ['all', '全部'],
                ['active', '进行中'],
                ['approval', '待确认'],
                ['completed', '已完成'],
              ] as const
            ).map(([value, label]) => (
              <Button
                key={value}
                variant="ghost"
                size="sm"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {label}
              </Button>
            ))}
          </div>
        </>
      )}
      {groups.map((label, i) => {
        const entries = visible.filter(c => groupIndex(c) === i);
        return entries.length ? (
          <section key={label} aria-label={label}>
            <p className="mb-1 mt-3 px-2 text-xs text-kb-fg-muted">{label}</p>
            {entries.map(c => (
              <Button
                key={c.id}
                variant="ghost"
                className={cn(
                  'w-full justify-start rounded-kb-control px-2 font-normal',
                  selectedId === c.id && 'bg-kb-surface/90 font-semibold',
                )}
                aria-current={selectedId === c.id ? 'page' : undefined}
                onClick={() => onSelect(c.id)}
              >
                <span className="min-w-0 flex-1 truncate text-left">{c.title}</span>
                {c.pendingApprovals > 0 && (
                  <Badge tone="warning" aria-label={`${c.pendingApprovals} 条待确认`}>
                    {c.pendingApprovals}
                  </Badge>
                )}
              </Button>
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
          <p>{!conversations.length ? '还没有会话' : query ? '没有找到相关会话' : '没有符合筛选的会话'}</p>
          {conversations.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setQuery('');
                setFilter('all');
              }}
            >
              {query ? '清除搜索' : '查看全部会话'}
            </Button>
          )}
        </div>
      ) : null}
    </nav>
  );
}
