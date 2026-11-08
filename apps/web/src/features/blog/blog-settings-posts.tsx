import { ExternalLink, FileText, Link, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useBackendClient } from '../../app/providers';
import { Button, buttonVariants } from '@dontskb/ui/kit/button';
import { EmptyState } from '../../ui/empty-state';
import { Field } from '../../ui/field';
import { InlineNotice } from '../../ui/inline-notice';
import { Input } from '@dontskb/ui/kit/input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@dontskb/ui/kit/select';
import { Badge } from '@dontskb/ui/kit/badge';
import { type BlogPostRecord, createBlogApi } from './blog-api';

export function BlogSettingsPosts({
  posts,
  siteKey,
  origin,
  busy,
  unknown,
  onWithdraw,
}: {
  posts: BlogPostRecord[];
  siteKey: string;
  origin: string | null;
  busy: boolean;
  unknown: boolean;
  onWithdraw: (post: BlogPostRecord) => void;
}) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const composing = useRef(false);
  const guardComposition = (event: KeyboardEvent) => {
    if (
      (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) &&
      ['Enter', 'Escape'].includes(event.key)
    ) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  const client = useBackendClient();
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
    <div className="min-w-0">
      <h3 className="sr-only">文章管理</h3>
      <p className="mt-0 mb-4 text-sm leading-7 text-kb-fg-muted">
        管理公开版本，或打开来源编辑下一次发布。标签修改先保存在发布草稿中。
      </p>
      <div className="grid items-end gap-3 min-[500px]:grid-cols-[minmax(0,1fr)_auto]">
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
          value={status}
          onValueChange={value => {
            setStatus(value);
            setCursors([undefined]);
          }}
        >
          <SelectTrigger
            aria-label="文章状态"
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onKeyDownCapture={guardComposition}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onKeyDownCapture={guardComposition}
            onEscapeKeyDown={event => {
              if (composing.current || event.isComposing || event.keyCode === 229) event.preventDefault();
            }}
          >
            <SelectItem value="all">全部状态</SelectItem>
            <SelectItem value="published">已发布</SelectItem>
            <SelectItem value="unpublished">草稿</SelectItem>
            <SelectItem value="withdrawn">已撤回</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {error && <InlineNotice tone="error">{error}</InlineNotice>}
      <p className="text-xs text-kb-fg-muted">
        共 {page.total} 篇 · 第 {cursors.length} 页{loading && ' · 正在读取…'}
      </p>
      {visible.length ? (
        <div className="mb-3.5 overflow-hidden rounded-[14px] border border-solid border-kb-line">
          <ul className="m-0 list-none p-0" aria-label="博客文章">
            {visible.map(post => (
              <li
                key={post.id}
                className="flex flex-wrap items-center gap-3 border-0 border-b border-solid border-kb-line px-3.5 py-2.75 last:border-b-0"
              >
                <div className="min-w-0 flex-1 basis-48">
                  <h4 className="m-0 break-words text-[13px] font-medium">{post.metadata.title}</h4>
                  {post.slug && (
                    <p className="my-1 flex gap-1 break-all text-[11.5px] text-kb-fg-faint">
                      <Link size={13} aria-hidden="true" />
                      <span>
                        /blog/{siteKey}/{post.slug}
                      </span>
                    </p>
                  )}
                  {post.metadata.tags.length > 0 && (
                    <p className="mt-2 mb-0 flex flex-wrap gap-1 text-xs text-kb-fg-muted">
                      {post.metadata.tags.map(tag => (
                        <span key={tag.slug} className="rounded-md border border-kb-line px-2 py-1">
                          {tag.name}
                        </span>
                      ))}
                    </p>
                  )}
                </div>
                <div className="min-w-0">
                  {' '}
                  <p className="mt-1 mb-0 text-xs leading-6 text-kb-fg-muted">
                    <Badge tone={post.status === 'published' ? 'success' : 'neutral'}>
                      {post.status === 'published' ? '已发布' : post.status === 'withdrawn' ? '已撤回' : '草稿'}
                    </Badge>{' '}
                    {post.currentVersion === undefined ? '' : `版本 ${post.currentVersion}`}
                  </p>
                  {post.publishedAt && (
                    <p className="my-1 text-[11.5px] text-kb-fg-faint">
                      发布时间：
                      <time dateTime={post.publishedAt}>{new Date(post.publishedAt).toLocaleString('zh-CN')}</time>
                    </p>
                  )}
                  <p className="my-1 text-[11.5px] text-kb-fg-faint">
                    {post.status === 'published'
                      ? '公开快照保持独立'
                      : post.status === 'withdrawn'
                        ? '公网访问已撤回'
                        : '尚未公开发布'}
                  </p>
                </div>
                <div className="flex items-center gap-1 text-[11.5px] text-kb-fg-faint">
                  {post.sourceDocumentId ? (
                    <>
                      <FileText size={16} aria-hidden="true" />
                      <span>源文档保留</span>
                    </>
                  ) : (
                    <span>来源已删除</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {post.status === 'published' && origin && post.slug && (
                    <a
                      className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                      target="_blank"
                      rel="noopener noreferrer"
                      href={`${origin}/blog/${siteKey}/${post.slug}`}
                    >
                      打开公开页面 <ExternalLink size={14} aria-hidden="true" />
                    </a>
                  )}
                  {post.sourceDocumentId && (
                    <a
                      href={`/documents/${post.sourceDocumentId}`}
                      className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                    >
                      <FileText size={14} aria-hidden="true" /> 打开源页面
                    </a>
                  )}
                  {post.status === 'published' && (
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={loading || busy || unknown}
                      onClick={() => onWithdraw(post)}
                    >
                      撤回
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <EmptyState icon={<FileText size={24} />}>
          {page.total ? '没有符合筛选条件的文章。' : '打开文章，点击右上角的“发布”；窄屏下从页面操作菜单进入。'}
        </EmptyState>
      )}
      <aside className="flex items-start gap-2 rounded-[14px] bg-kb-subtle p-3.5 text-[12px] text-kb-fg-muted [&_p]:mb-0">
        <ShieldCheck size={22} aria-hidden="true" />
        <div>
          <strong>公开版本与知识库分开保存</strong>
          <p>撤回会停止公开文章与媒体访问。知识库中的来源文档会保留，继续编辑后可再次预览发布。</p>
        </div>
      </aside>
      <nav className="mt-3 flex justify-end gap-2" aria-label="文章管理分页">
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
