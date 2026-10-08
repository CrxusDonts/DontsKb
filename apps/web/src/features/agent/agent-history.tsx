import { Checkbox } from '../../ui/checkbox';
import { Fragment, useEffect, useRef, useState } from 'react';
import { InlineNotice } from '../../ui/inline-notice';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { SegmentedControl } from '../../ui/segmented-control';
import { purposeLabels } from './agent-business-result';
import type { AgentConversation } from './agent-types';
import type { useAgentConversation } from './use-agent-conversation';

function dateGroup(date: string) {
  const now = new Date();
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const time = new Date(date).getTime();
  return time >= day ? '今天' : time >= day - 7 * 86400000 ? '近 7 天' : '更早';
}
export function AgentHistory({
  agent,
  onSelect,
}: {
  agent: ReturnType<typeof useAgentConversation>;
  onSelect: () => void;
}) {
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [group, setGroup] = useState<'chat' | 'tasks'>('chat');
  const [items, setItems] = useState<AgentConversation[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<'list' | 'more' | null>(null);
  const generation = useRef(0);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null);
  useEffect(() => {
    const request = ++generation.current;
    setLoading(true);
    setLoadingMore(false);
    setLoadError(null);
    setItems([]);
    setCursor(null);
    const timer = setTimeout(() => {
      void agent
        .list(query, archived, undefined, group)
        .then(value => {
          if (request === generation.current) {
            setItems(value.items);
            setCursor(value.nextCursor);
          }
        })
        .catch(() => {
          if (request === generation.current) setLoadError('list');
        })
        .finally(() => {
          if (request === generation.current) setLoading(false);
        });
    }, 200);
    return () => {
      generation.current += 1;
      clearTimeout(timer);
    };
  }, [query, archived, revision, group]);
  const loadMore = async () => {
    if (!cursor || loading || loadingMore) return;
    const request = generation.current;
    setLoadingMore(true);
    setLoadError(null);
    try {
      const next = await agent.list(query, archived, cursor, group);
      if (request === generation.current) {
        setItems(previous => [...new Map([...previous, ...next.items].map(item => [item.id, item])).values()]);
        setCursor(next.nextCursor);
      }
    } catch {
      if (request === generation.current) setLoadError('more');
    } finally {
      if (request === generation.current) setLoadingMore(false);
    }
  };
  return (
    <section className="agent-history flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="agent-history-controls shrink-0 border-b border-subtle px-5 pt-5 pb-3">
        <h2 className="mt-0 mb-1 text-lg font-semibold">助手历史</h2>
        <p className="mt-0 mb-3 text-xs leading-relaxed text-muted">回到之前的思路，或查看功能任务的处理结果。</p>
        <SegmentedControl
          label="历史类型"
          value={group}
          items={[
            { value: 'chat', label: '对话' },
            { value: 'tasks', label: '功能任务' },
          ]}
          onChange={setGroup}
          className="mb-4 w-full [&>button]:flex-1"
        />
        <label className="block text-xs leading-relaxed text-muted">
          搜索标题和消息
          <Input
            className="mt-2"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="搜索会话…"
          />
        </label>
        <label className="agent-check inline-flex min-h-11 items-center gap-2 text-xs text-muted">
          <Checkbox checked={archived} onChange={event => setArchived(event.target.checked)} />
          已归档
        </label>
      </div>
      <div className="agent-history-results min-h-0 flex-1 overflow-auto px-4 pb-4">
        {loading ? <LoadingPlaceholder label="正在读取会话…" list compact /> : null}
        {loadError ? (
          <InlineNotice
            tone="error"
            className="my-4"
            action={
              <Button
                size="sm"
                onClick={() => (loadError === 'list' ? setRevision(value => value + 1) : void loadMore())}
              >
                {loadError === 'list' ? '重试读取会话' : '重试加载更多'}
              </Button>
            }
          >
            {loadError === 'list' ? '会话历史暂时无法读取，请重试。' : '更多会话暂时无法读取，已有会话仍可打开。'}
          </InlineNotice>
        ) : !loading && !items.length ? (
          <p className="agent-history-empty">
            {query.trim()
              ? '没有找到匹配的会话，试试其他关键词。'
              : archived
                ? '还没有归档的会话。'
                : group === 'tasks'
                  ? '还没有功能任务，博客发布或收集处理的记录会保存在这里。'
                  : '还没有会话，开始一次新的对话吧。'}
          </p>
        ) : null}
        <ul className="m-0 list-none p-0" aria-busy={loading || undefined}>
          {items.map((item, index) => (
            <Fragment key={item.id}>
              {index === 0 || dateGroup(items[index - 1]?.updatedAt ?? '') !== dateGroup(item.updatedAt) ? (
                <li className="agent-history-group">
                  <h3 className="mt-4 mb-2 text-xs font-medium text-muted">{dateGroup(item.updatedAt)}</h3>
                </li>
              ) : null}
              <li className="agent-history-item mb-1 rounded-lg px-1 py-2 transition-colors hover:bg-panel">
                <Button
                  variant="ghost"
                  disabled={agent.busy}
                  className="agent-history-open flex w-full flex-col items-start gap-1.5 px-2 text-left [&>strong]:text-sm [&>strong]:font-medium [&>strong]:[overflow-wrap:anywhere]"
                  onClick={() => {
                    agent.setConversationId(item.id);
                    onSelect();
                  }}
                >
                  <strong>{item.title}</strong>
                  {item.purpose && item.purpose !== 'chat' ? (
                    <span className="text-xs text-muted">{purposeLabels[item.purpose]}</span>
                  ) : null}
                  <time className="text-xs text-subtle">{new Date(item.updatedAt).toLocaleDateString('zh-CN')}</time>
                </Button>
                {editing === item.id ? (
                  <form
                    className="space-y-2 px-2 py-3"
                    onSubmit={event => {
                      event.preventDefault();
                      void agent.act(async () => {
                        await agent.update(item, { title: name.trim() });
                        setEditing(null);
                        setRevision(value => value + 1);
                      });
                    }}
                  >
                    <label className="block text-xs leading-relaxed text-muted">
                      会话名称
                      <Input
                        className="mt-2"
                        value={name}
                        onChange={event => setName(event.target.value)}
                        maxLength={120}
                      />
                    </label>
                    <Button variant="primary" type="submit" disabled={!name.trim() || agent.busy}>
                      保存名称
                    </Button>
                    <Button variant="ghost" type="button" onClick={() => setEditing(null)}>
                      取消
                    </Button>
                  </form>
                ) : (
                  <div className="agent-row flex flex-wrap gap-0.5 pl-1 text-xs text-muted [&>button]:min-h-7 pointer-coarse:[&>button]:min-h-11 [&>button]:px-2 [&>button]:text-xs">
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setEditing(item.id);
                        setName(item.title);
                      }}
                    >
                      重命名
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() =>
                        void agent.act(async () => {
                          await agent.update(item, { archived: !item.archived });
                          setRevision(value => value + 1);
                        })
                      }
                    >
                      {item.archived ? '取消归档' : '归档'}
                    </Button>
                    <Button variant="ghost" onClick={() => setDeleting(item.id)}>
                      删除
                    </Button>
                  </div>
                )}
                {deleting === item.id ? (
                  <div className="rounded-lg bg-[var(--status-danger-surface)] p-3 text-xs text-danger" role="alert">
                    <p>删除此对话？已应用到文章的修改会保留。</p>
                    <Button
                      variant="ghost"
                      disabled={agent.busy}
                      onClick={() =>
                        void agent.act(async () => {
                          await agent.remove(item.id);
                          setDeleting(null);
                          setRevision(value => value + 1);
                        })
                      }
                    >
                      确认删除对话
                    </Button>
                    <Button variant="ghost" onClick={() => setDeleting(null)}>
                      取消
                    </Button>
                  </div>
                ) : null}
              </li>
            </Fragment>
          ))}
        </ul>
        {cursor && loadError !== 'more' ? (
          <Button variant="ghost" busy={loadingMore} onClick={() => void loadMore()}>
            {loadingMore ? '正在加载更多…' : '加载更多'}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
