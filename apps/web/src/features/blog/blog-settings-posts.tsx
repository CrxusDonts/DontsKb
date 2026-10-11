import {
  ArrowSquareOutIcon,
  ArticleIcon,
  GlobeIcon,
  FileTextIcon,
  ArchiveIcon,
  LinkIcon,
  ShieldCheckIcon,
} from '@phosphor-icons/react';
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
    <div className="blog-posts-workbench">
      <h3 className="mt-0 mb-2 text-base font-semibold">文章管理</h3>
      <p className="mt-0 mb-4 text-sm leading-7 text-muted">
        管理公开版本，或打开来源编辑下一次发布。标签修改先保存在发布草稿中。
      </p>
      <div className="blog-posts-summary" aria-label="当前列表统计">
        {[
          ['公开文章', visible.filter(post => post.status === 'published').length, GlobeIcon],
          ['发布草稿', visible.filter(post => post.status === 'unpublished').length, FileTextIcon],
          ['撤回文章', visible.filter(post => post.status === 'withdrawn').length, ArchiveIcon],
        ].map(([label, count, Icon]) => {
          const SummaryIcon = Icon as typeof GlobeIcon;
          return (
            <section className="blog-posts-stat" key={String(label)}>
              <div>
                <span>{String(label)}</span>
                <SummaryIcon size={20} aria-hidden="true" />
              </div>
              <strong>
                {Number(count)}
                <small> 篇</small>
              </strong>
              <p>当前筛选页的实际记录</p>
            </section>
          );
        })}
      </div>
      <div className="blog-posts-toolbar">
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
        <div className="blog-posts-table">
          <div className="blog-posts-table-heading" aria-hidden="true">
            <span>文章标题与公开路径</span>
            <span>发布版本与状态</span>
            <span>知识库来源</span>
            <span>操作</span>
          </div>
          <ul className="blog-posts-list" aria-label="博客文章">
            {visible.map(post => (
              <li key={post.id} className="blog-post-card">
                <div className="blog-post-identity">
                  <h4 className="blog-post-card-title">{post.metadata.title}</h4>
                  {post.slug && (
                    <p className="blog-post-path">
                      <LinkIcon size={13} aria-hidden="true" />
                      <span>/blog/{post.slug}</span>
                    </p>
                  )}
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
                <div className="blog-post-version">
                  {' '}
                  <p className="mt-1 mb-0 text-xs leading-6 text-muted">
                    <span
                      className={`mr-2 rounded-md px-2 py-1 ${post.status === 'published' ? 'bg-selected text-accent' : 'bg-panel text-muted'}`}
                    >
                      {post.status === 'published' ? '已发布' : post.status === 'withdrawn' ? '已撤回' : '草稿'}
                    </span>
                    版本 {post.currentVersion}
                  </p>
                  <p className="blog-post-version-note">
                    {post.status === 'published'
                      ? '公开快照保持独立'
                      : post.status === 'withdrawn'
                        ? '公网访问已撤回'
                        : '尚未公开发布'}
                  </p>
                </div>
                <div className="blog-post-source">
                  {post.sourceDocumentId ? (
                    <>
                      <FileTextIcon size={16} aria-hidden="true" />
                      <span>源文档保留</span>
                    </>
                  ) : (
                    <span>来源已删除</span>
                  )}
                </div>
                <div className="blog-post-card-actions">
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
        </div>
      ) : (
        <EmptyState icon={<ArticleIcon size={24} />}>
          {page.total ? '没有符合筛选条件的文章。' : '打开文章，点击右上角的“发布”；窄屏下从页面操作菜单进入。'}
        </EmptyState>
      )}
      <aside className="blog-withdrawal-note">
        <ShieldCheckIcon size={22} aria-hidden="true" />
        <div>
          <strong>公开版本与知识库分开保存</strong>
          <p>撤回会停止公开文章与媒体访问。知识库中的来源文档会保留，继续编辑后可再次预览发布。</p>
        </div>
      </aside>
      <nav className="blog-posts-pagination flex gap-2" aria-label="文章管理分页">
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
