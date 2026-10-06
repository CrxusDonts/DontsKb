import {
  ArrowsMergeIcon,
  ArrowsClockwiseIcon,
  PencilSimpleIcon,
  TagIcon,
  TrashIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { Button } from '../../ui/button';
import { Dialog } from '../../ui/dialog';
import { EmptyState } from '../../ui/empty-state';
import { Field } from '../../ui/field';
import { InlineNotice } from '../../ui/inline-notice';
import { Input } from '../../ui/input';
import { Select } from '../../ui/select';
import { BlogApiError, type BlogPostRecord, createBlogApi } from './blog-api';
import { collectBlogTags } from './blog-tags';

type TagAction = { slug: string; kind: 'rename' | 'merge' | 'remove' | 'inspect' };
const actionTitles = { rename: '重命名标签', merge: '合并标签', remove: '移除标签', inspect: '关联文章' };
export function BlogTagManager({
  posts,
  onPostsChange,
  blocked = false,
  onBusyChange,
}: {
  posts: BlogPostRecord[];
  onPostsChange: (posts: BlogPostRecord[]) => void;
  blocked?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const client = useApiClient();
  const api = useMemo(() => createBlogApi(client), [client]);
  const tags = useMemo(() => collectBlogTags(posts), [posts]);
  const [query, setQuery] = useState('');
  const [action, setAction] = useState<TagAction | null>(null);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'error' | 'success' } | null>(null);
  const active = useRef(false);
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (action?.kind === 'rename') nameInput.current?.focus();
  }, [action]);
  const selected = tags.find(value => value.tag.slug === action?.slug);
  const replacement =
    action?.kind === 'rename'
      ? { name: name.trim(), slug: action.slug }
      : (tags.find(value => value.tag.slug === target)?.tag ?? null);
  const canSubmit = Boolean(
    !needsRefresh &&
      selected &&
      action?.kind !== 'inspect' &&
      (action?.kind === 'remove' ||
        (replacement &&
          (action?.kind !== 'rename' ||
            (replacement.name && (selected.names.length > 1 || replacement.name !== selected.tag.name))))),
  );
  const start = (kind: TagAction['kind'], slug: string) => {
    setNotice(needsRefresh ? { tone: 'error', text: '请先重新读取标签，核对上次修改结果后再继续。' } : null);
    setName(tags.find(value => value.tag.slug === slug)?.tag.name ?? '');
    setTarget('');
    setAction({ kind, slug });
  };
  const refresh = async () => {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setNotice(null);
    try {
      onPostsChange(await api.posts());
      setNeedsRefresh(false);
      setNotice({ tone: 'success', text: '已重新读取标签，请核对当前文章后继续。' });
    } catch (error) {
      setNotice({ tone: 'error', text: error instanceof Error ? error.message : '无法读取标签，请重试。' });
    } finally {
      active.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  };
  const submit = async () => {
    if (active.current || blocked || !canSubmit || !selected || !action) return;
    active.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setNotice(null);
    try {
      const changed = await api.changeTags({
        slug: action.slug,
        replacement: action.kind === 'remove' ? null : replacement,
        posts: selected.posts.map(post => ({ id: post.id, baseRevision: post.revision })),
      });
      const updated = new Map(changed.map(post => [post.id, post]));
      onPostsChange(posts.map(post => updated.get(post.id) ?? post));
      setNeedsRefresh(false);
      setAction(null);
      setNotice({
        tone: 'success',
        text: `已更新 ${changed.length} 篇文章的发布草稿。重新发布这些文章后，博客标签才会更新。`,
      });
    } catch (error) {
      setNeedsRefresh(true);
      const detail = error instanceof Error ? error.message : '标签修改未能完成。';
      setNotice({
        tone: 'error',
        text:
          error instanceof BlogApiError && [400, 401, 404, 409, 422].includes(error.status)
            ? `${detail} 请重新读取标签后再试，填写内容已保留。`
            : `未能确认修改结果。${detail} 请重新读取标签，核对是否已保存。`,
      });
    } finally {
      active.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  };
  const feedback = notice && <InlineNotice tone={notice.tone}>{notice.text}</InlineNotice>;
  const filtered = tags.filter(value =>
    [value.tag.slug, ...value.names].some(text =>
      text.normalize('NFKC').toLocaleLowerCase().includes(query.trim().normalize('NFKC').toLocaleLowerCase()),
    ),
  );
  return (
    <section className="min-w-0 pt-5" aria-labelledby="blog-tags-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="blog-tags-heading" className="m-0 text-base font-semibold">
            文章标签
          </h3>
          <p className="mt-2 mb-0 text-sm leading-7 text-muted">
            集中整理文章发布草稿中的标签。修改后需要重新发布相关文章。
          </p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          busy={busy && !action}
          disabled={blocked || busy}
          onClick={() => void refresh()}
        >
          <ArrowsClockwiseIcon size={16} aria-hidden="true" />
          重新读取标签
        </Button>
      </div>
      <div className="mt-4 grid gap-3">
        {!action && feedback}
        <Field label="搜索标签">
          {props => (
            <Input
              {...props}
              type="search"
              value={query}
              placeholder="名称或标签网址"
              onChange={event => setQuery(event.target.value)}
            />
          )}
        </Field>
        <span className="text-xs text-muted">
          {tags.length} 个标签 · {posts.length} 篇文章
        </span>
      </div>
      {filtered.length ? (
        <ul className="m-0 mt-3 list-none p-0" aria-label="文章标签">
          {filtered.map(value => (
            <li
              key={value.tag.slug}
              className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-subtle py-4 last:border-b-0"
            >
              <div className="min-w-0">
                <h4 className="m-0 flex items-center gap-2 break-words text-sm font-medium">
                  <TagIcon size={16} className="shrink-0 text-muted" aria-hidden="true" />
                  {value.tag.name}
                </h4>
                <p className="mt-1 mb-0 break-all text-xs leading-6 text-muted">
                  {value.tag.slug}
                  {value.names.length > 1 && ' · 存在不同名称，可重命名统一'}
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-1 justify-start px-0"
                  aria-label={`关联文章 ${value.tag.name}`}
                  onClick={() => start('inspect', value.tag.slug)}
                >
                  {value.posts.length} 篇文章
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`重命名 ${value.tag.name}`}
                  disabled={blocked || busy}
                  onClick={() => start('rename', value.tag.slug)}
                >
                  <PencilSimpleIcon size={15} aria-hidden="true" />
                  重命名
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`合并 ${value.tag.name}`}
                  disabled={blocked || busy || tags.length < 2}
                  onClick={() => start('merge', value.tag.slug)}
                >
                  <ArrowsMergeIcon size={15} aria-hidden="true" />
                  合并
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`移除 ${value.tag.name}`}
                  disabled={blocked || busy}
                  onClick={() => start('remove', value.tag.slug)}
                >
                  <TrashIcon size={15} aria-hidden="true" />
                  移除
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={<TagIcon size={24} />}>
          {tags.length ? '没有匹配的标签。' : '发布文章时添加标签，会在这里统一管理。'}
        </EmptyState>
      )}
      <Dialog
        open={Boolean(action)}
        onOpenChange={value => {
          if (!value && !busy) setAction(null);
        }}
        aria-labelledby="tag-action-title"
        className="w-[min(36rem,calc(100vw-2rem))] overflow-hidden p-0 [&[open]]:flex [&[open]]:flex-col"
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-subtle px-5 py-4">
          <h2 id="tag-action-title" className="m-0 text-lg font-semibold">
            {action && actionTitles[action.kind]}
            {selected && ` · ${selected.tag.name}`}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0 rounded-full border border-subtle"
            aria-label="关闭标签管理"
            disabled={busy}
            onClick={() => setAction(null)}
          >
            <XIcon size={18} aria-hidden="true" />
          </Button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4">
          {feedback}
          {selected ? (
            <div className="grid gap-4">
              {action?.kind === 'rename' && (
                <Field label="标签名称" description="保持原标签网址，只修改显示名称。">
                  {props => (
                    <Input
                      {...props}
                      ref={nameInput}
                      maxLength={50}
                      value={name}
                      disabled={busy}
                      onChange={event => setName(event.target.value)}
                    />
                  )}
                </Field>
              )}
              {action?.kind === 'merge' && (
                <Field label="合并到" description="文章中已有目标标签会自动去重。">
                  {props => (
                    <Select {...props} value={target} disabled={busy} aria-label="合并到" onValueChange={setTarget}>
                      <option value="">选择已有标签</option>
                      {tags
                        .filter(value => value.tag.slug !== action.slug)
                        .map(value => (
                          <option key={value.tag.slug} value={value.tag.slug}>
                            {value.tag.name}
                          </option>
                        ))}
                    </Select>
                  )}
                </Field>
              )}
              {action?.kind !== 'inspect' && (
                <p className="m-0 text-sm leading-7 text-muted">
                  将修改 {selected.posts.length} 篇文章的发布草稿。已公开的版本保持原样，重新发布文章后才会生效。
                </p>
              )}
              <div>
                <h3 className="m-0 mb-2 text-sm font-medium">
                  {action?.kind === 'inspect' ? '使用这个标签的文章' : '本次涉及的文章'}
                </h3>
                <ul className="m-0 list-none divide-y divide-subtle p-0">
                  {selected.posts.map(post => (
                    <li key={post.id} className="py-2 text-sm">
                      {post.sourceDocumentId ? (
                        <a
                          href={`/documents/${post.sourceDocumentId}`}
                          className="break-words text-accent hover:underline"
                        >
                          {post.metadata.title}
                        </a>
                      ) : (
                        <span className="break-words">
                          {post.metadata.title} <span className="text-xs text-muted">· 来源已删除</span>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <p className="text-sm leading-7 text-muted">这个标签已变化，请重新读取后再操作。</p>
          )}
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-subtle px-5 py-4">
          <Button variant="ghost" disabled={busy} onClick={() => setAction(null)}>
            取消
          </Button>
          {notice?.tone === 'error' && (
            <Button size="sm" disabled={busy || blocked} onClick={() => void refresh()}>
              重新读取标签
            </Button>
          )}
          {action?.kind !== 'inspect' && (
            <Button variant="primary" busy={busy} disabled={blocked || !canSubmit} onClick={() => void submit()}>
              确认修改草稿
            </Button>
          )}
        </footer>
      </Dialog>
    </section>
  );
}
