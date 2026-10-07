import { ArrowSquareOutIcon, ArticleIcon } from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { Button, buttonClassName } from '../../ui/button';
import { EmptyState } from '../../ui/empty-state';
import { Field } from '../../ui/field';
import { InlineNotice } from '../../ui/inline-notice';
import { Input } from '../../ui/input';
import { Select } from '../../ui/select';
import { type BlogPostRecord, createBlogApi } from './blog-api';

export function BlogSettingsPosts({
  posts,
  origin,
  busy,
  unknown,
  withdrawalId,
  onWithdraw,
}: {
  posts: BlogPostRecord[];
  origin: string | null;
  busy: boolean;
  unknown: boolean;
  withdrawalId: string | undefined;
  onWithdraw: (post: BlogPostRecord) => void;
}) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const client = useApiClient();
  const api = useMemo(() => createBlogApi(client), [client]);
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [page, setPage] = useState({ items: posts, total: posts.length, nextCursor: null as string | null });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const cursor = cursors.at(-1);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void api
      .posts({
        ...(cursor ? { cursor } : {}),
        ...(query.trim() ? { q: query.trim() } : {}),
        ...(status !== 'all' ? { status: status as BlogPostRecord['status'] } : {}),
      })
      .then(value => {
        if (!current) return;
        if (!value.items.length && cursor) setCursors(old => old.slice(0, -1));
        else setPage(value);
      })
      .catch(error => {
        if (current) setError(error instanceof Error ? error.message : '无法读取文章');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [api, cursor, query, status, posts]);
  const updates = new Map(posts.map(post => [post.id, post]));
  const visible = page.items.map(post => {
    const updated = updates.get(post.id);
    return updated && updated.revision > post.revision ? updated : post;
  });
  return (
    <div className="py-4">
      <h3 className="mt-0 mb-2 text-base font-semibold">文章管理</h3>
      <p className="mt-0 mb-4 text-sm leading-7 text-muted">
        管理公开版本，或打开来源编辑下一次发布。标签修改先保存在发布草稿中。
      </p>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <Field label="搜索博客文章">
          {props => (
            <Input
              {...props}
              value={query}
              onChange={event => {
                setQuery(event.target.value);
                setCursors([undefined]);
              }}
              placeholder="搜索文章标题或标签"
            />
          )}
        </Field>
        <Select
          aria-label="文章状态"
          value={status}
          onValueChange={value => {
            setStatus(value);
            setCursors([undefined]);
          }}
        >
          <option value="all">全部状态</option>
          <option value="published">已发布</option>
          <option value="unpublished">草稿</option>
          <option value="withdrawn">已撤回</option>
        </Select>
      </div>
      {error && <InlineNotice tone="error">{error}</InlineNotice>}
      <p className="text-xs text-muted">
        共 {page.total} 篇 · 第 {cursors.length} 页{loading && ' · 正在读取…'}
      </p>
      {visible.length ? (
        <ul className="m-0 list-none p-0" aria-label="博客文章">
          {visible.map(post => (
            <li
              key={post.id}
              className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-subtle py-4 last:border-b-0"
            >
              <div className="min-w-0 flex-1">
                <h4 className="m-0 break-words text-sm font-medium">{post.metadata.title}</h4>
                <p className="mt-1 mb-0 text-xs leading-6 text-muted">
                  <span
                    className={`mr-2 rounded-md px-2 py-1 ${post.status === 'published' ? 'bg-selected text-accent' : 'bg-panel text-muted'}`}
                  >
                    {post.status === 'published' ? '已发布' : post.status === 'withdrawn' ? '已撤回' : '草稿'}
                  </span>
                  版本 {post.currentVersion}
                  {!post.sourceDocumentId && ' · 来源已删除'}
                </p>
                {post.metadata.tags.length > 0 && (
                  <p className="mt-2 mb-0 flex flex-wrap gap-1 text-xs text-muted">
                    {post.metadata.tags.map(tag => (
                      <span key={tag.slug} className="rounded-md border border-subtle px-2 py-1">
                        {tag.name}
                      </span>
                    ))}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1">
                {post.status === 'published' && origin && post.slug && (
                  <a
                    className={buttonClassName({ variant: 'ghost', size: 'sm' })}
                    target="_blank"
                    rel="noopener noreferrer"
                    href={`${origin}/blog/${post.slug}`}
                  >
                    阅读 <ArrowSquareOutIcon size={14} aria-hidden="true" />
                  </a>
                )}
                {post.sourceDocumentId && (
                  <a
                    href={`/documents/${post.sourceDocumentId}`}
                    className={buttonClassName({ variant: 'ghost', size: 'sm' })}
                  >
                    打开来源
                  </a>
                )}
                {post.status === 'published' && (
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={loading || busy || (unknown && withdrawalId !== post.id)}
                    onClick={() => onWithdraw(post)}
                  >
                    {withdrawalId === post.id ? '重试撤回' : '撤回'}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={<ArticleIcon size={24} />}>
          {page.total ? '没有符合筛选条件的文章。' : '打开文章，点击右上角的“发布”；窄屏下从页面操作菜单进入。'}
        </EmptyState>
      )}
      <nav className="flex gap-2" aria-label="文章管理分页">
        <Button
          variant="ghost"
          disabled={loading || busy || unknown || cursors.length === 1}
          onClick={() => setCursors(value => value.slice(0, -1))}
        >
          上一页
        </Button>
        <Button
          variant="ghost"
          disabled={loading || busy || unknown || !page.nextCursor}
          onClick={() => setCursors(value => [...value, page.nextCursor!])}
        >
          下一页
        </Button>
      </nav>
    </div>
  );
}
