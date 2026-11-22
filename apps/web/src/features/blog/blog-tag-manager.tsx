import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Input } from '@dontskb/ui/kit/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Hash, Merge, Pencil, RefreshCw, Search, Tag, Trash2, X } from 'lucide-react';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { EmptyState } from '../../ui/empty-state';
import { Field } from '../../ui/field';
import { isImeComposing } from '../../ui/ime';
import { InlineNotice } from '../../ui/inline-notice';
import { BlogApiError, type BlogPostRecord, type BlogTagPage, createBlogApi } from './blog-api';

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
  const client = useBackendClient();
  const api = useMemo(() => createBlogApi(client), [client]);
  const [catalog, setCatalog] = useState<BlogTagPage>({
    items: [],
    total: 0,
    nextCursor: null,
  });
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [association, setAssociation] = useState<{ items: BlogPostRecord[]; total: number; nextCursor: string | null }>(
    {
      items: [],
      total: 0,
      nextCursor: null,
    },
  );
  const [batchCursor, setBatchCursor] = useState<string | undefined>();
  const tags = catalog.items.map(value => ({
    tag: { name: value.name, slug: value.slug },
    names: value.names,
    count: value.count,
    posts: association.items,
  }));
  const [query, setQuery] = useState('');
  const [action, setAction] = useState<TagAction | null>(null);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [targetQuery, setTargetQuery] = useState('');
  const [targetTags, setTargetTags] = useState<BlogTagPage['items']>([]);
  useEffect(() => {
    if (action?.kind !== 'merge') return;
    let current = true;
    void api
      .tags({ q: targetQuery })
      .then(page => {
        if (current) setTargetTags(page.items);
      })
      .catch(error => {
        if (current) setNotice({ tone: 'error', text: String(error) });
      });
    return () => {
      current = false;
    };
  }, [api, action?.kind, targetQuery]);
  const [busy, setBusy] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'error' | 'success' } | null>(null);
  const active = useRef(false);
  const composing = useRef(false);
  const guardComposition = (event: KeyboardEvent) => {
    if ((composing.current || isImeComposing(event)) && ['Escape', 'Enter'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  const nameInput = useRef<HTMLInputElement>(null);
  const actionTrigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (action?.kind === 'rename' && !busy) nameInput.current?.focus();
  }, [action, busy]);
  const [selectedTag, setSelectedTag] = useState<(typeof tags)[number] | undefined>();
  const selected = selectedTag ? { ...selectedTag, posts: association.items } : undefined;
  const directoryCursor = cursors.at(-1);
  useEffect(() => {
    if (directoryCursor && !catalog.items.length) setCursors(current => current.slice(0, -1));
  }, [directoryCursor, catalog]);
  useEffect(() => {
    let current = true;
    void api
      .tags({ ...(query.trim() ? { q: query.trim() } : {}), ...(directoryCursor ? { cursor: directoryCursor } : {}) })
      .then(page => {
        if (current) setCatalog(page);
      })
      .catch(error => {
        if (current) setNotice({ tone: 'error', text: error instanceof Error ? error.message : '无法读取标签' });
      });
    return () => {
      current = false;
    };
  }, [api, query, directoryCursor]);
  const readBatch = async (slug: string, cursor?: string) => {
    const page = await api.posts({ tag: slug, limit: 100, ...(cursor ? { cursor } : {}) });
    setAssociation(page);
    setBatchCursor(cursor);
  };
  const replacement =
    action?.kind === 'rename'
      ? { name: name.trim(), slug: action.slug }
      : (targetTags.find(value => value.slug === target) ?? null);
  const canSubmit = Boolean(
    !needsRefresh &&
      selected &&
      selected.posts.length > 0 &&
      action?.kind !== 'inspect' &&
      (action?.kind === 'remove' ||
        (replacement &&
          (action?.kind !== 'rename' ||
            (replacement.name && (selected.names.length > 1 || replacement.name !== selected.tag.name))))),
  );
  const start = (kind: TagAction['kind'], slug: string) => {
    if (active.current || blocked) return;
    actionTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setNotice(needsRefresh ? { tone: 'error', text: '请先重新读取标签，核对上次修改结果后再继续。' } : null);
    setName(tags.find(value => value.tag.slug === slug)?.tag.name ?? '');
    setTarget('');
    setTargetQuery('');
    setSelectedTag(tags.find(value => value.tag.slug === slug));
    setAssociation({ items: [], total: 0, nextCursor: null });
    setAction({ kind, slug });
    active.current = true;
    setBusy(true);
    onBusyChange?.(true);
    void readBatch(slug)
      .catch(error => setNotice({ tone: 'error', text: error instanceof Error ? error.message : '无法读取关联文章' }))
      .finally(() => {
        active.current = false;
        setBusy(false);
        onBusyChange?.(false);
      });
  };
  const refresh = async () => {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setNotice(null);
    try {
      const catalogPage = await api.tags({
        ...(query.trim() ? { q: query.trim() } : {}),
        ...(directoryCursor ? { cursor: directoryCursor } : {}),
      });
      if (action) await readBatch(action.slug, batchCursor);
      setCatalog(catalogPage);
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
        replacement:
          action.kind === 'remove' ? null : replacement && { name: replacement.name, slug: replacement.slug },
        posts: selected.posts.map(post => ({ id: post.id, baseRevision: post.revision })),
      });
      const updated = new Map(posts.map(post => [post.id, post]));
      for (const post of changed) updated.set(post.id, post);
      onPostsChange([...updated.values()]);
      setNeedsRefresh(false);
      setCatalog(
        await api.tags({
          ...(query.trim() ? { q: query.trim() } : {}),
          ...(directoryCursor ? { cursor: directoryCursor } : {}),
        }),
      );
      if (association.nextCursor) await readBatch(action.slug, association.nextCursor);
      else setAction(null);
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
    <TooltipProvider>
      <section className="min-w-0" aria-labelledby="blog-tags-heading">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 id="blog-tags-heading" className="m-0 text-base font-semibold text-kb-fg">
              文章标签
            </h3>
            <p className="mt-1 mb-0 text-[13px] leading-relaxed text-pretty text-kb-fg-muted">
              集中整理文章发布草稿中的标签。修改后需要重新发布相关文章。
            </p>
          </div>
          <Button
            size="sm"
            variant="ghost"
            aria-busy={busy && !action}
            disabled={blocked || (busy && !action)}
            onClick={() => void refresh()}
          >
            <RefreshCw size={15} aria-hidden="true" />
            重新读取标签
          </Button>
        </div>
        <div className="mb-4 grid gap-3">
          {!action && feedback}
          <search
            aria-label="筛选文章标签"
            className="grid items-end gap-3 rounded-kb-surface border border-solid border-kb-line bg-kb-surface p-4 min-[540px]:grid-cols-[minmax(0,1fr)_auto]"
          >
            <Field label="搜索标签" className="[&>label]:text-[12px] [&>label]:font-medium [&>label]:text-kb-fg">
              {props => (
                <div className="relative flex items-center">
                  <Search
                    size={14}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 text-kb-fg-faint"
                  />
                  <Input
                    {...props}
                    type="search"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="pl-8"
                    value={query}
                    placeholder="名称或标签网址"
                    onChange={event => {
                      setQuery(event.target.value);
                      setCursors([undefined]);
                    }}
                  />
                </div>
              )}
            </Field>
            <span className="inline-flex h-[34px] items-center rounded-kb-menu-item border border-solid border-kb-line bg-kb-panel px-3 text-[12px] text-kb-fg-muted">
              {catalog.total} 个标签
            </span>
          </search>
        </div>
        {filtered.length ? (
          <ul
            className="m-0 mb-4 list-none overflow-hidden rounded-kb-surface border border-solid border-kb-line bg-kb-surface p-0"
            aria-label="文章标签"
          >
            {filtered.map(value => (
              <li
                key={value.tag.slug}
                className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-0 border-b border-solid border-kb-line px-4.5 py-3.5 transition-colors hover:bg-kb-hover last:border-b-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-kb-control bg-kb-sidebar text-kb-fg-muted">
                      <Hash size={14} aria-hidden="true" />
                    </span>
                    <h4 className="m-0 break-words text-[14px] font-semibold text-kb-fg">{value.tag.name}</h4>
                    <code className="rounded-kb-menu-item border border-solid border-kb-line bg-kb-sidebar px-2 py-0.5 font-kb-mono text-[11px] text-kb-fg-muted">
                      {value.tag.slug}
                    </code>
                    {value.names.length > 1 && <Badge tone="warning">存在不同名称，可重命名统一</Badge>}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="rounded-kb-menu-item border border-solid border-kb-line bg-kb-panel px-2.5 text-[12px]"
                    aria-label={`关联文章 ${value.tag.name}`}
                    onClick={() => start('inspect', value.tag.slug)}
                  >
                    {value.count} 篇文章
                  </Button>
                  <Tooltip content="重命名标签">
                    <IconButton
                      variant="ghost"
                      size="sm"
                      label={`重命名 ${value.tag.name}`}
                      icon={<Pencil size={14} aria-hidden="true" />}
                      disabled={blocked || (busy && !action)}
                      onClick={() => start('rename', value.tag.slug)}
                    />
                  </Tooltip>
                  <Tooltip content="合并标签">
                    <IconButton
                      variant="ghost"
                      size="sm"
                      label={`合并 ${value.tag.name}`}
                      icon={<Merge size={14} aria-hidden="true" />}
                      disabled={blocked || (busy && !action)}
                      onClick={() => start('merge', value.tag.slug)}
                    />
                  </Tooltip>
                  <Tooltip content="移除标签">
                    <IconButton
                      variant="ghost"
                      size="sm"
                      className="text-kb-fg-muted hover:bg-kb-danger-tint hover:text-kb-danger"
                      label={`移除 ${value.tag.name}`}
                      icon={<Trash2 size={14} aria-hidden="true" />}
                      disabled={blocked || (busy && !action)}
                      onClick={() => start('remove', value.tag.slug)}
                    />
                  </Tooltip>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mb-4 rounded-kb-surface border border-solid border-kb-line bg-kb-surface p-4">
            <EmptyState icon={<Tag size={24} />}>
              {tags.length ? '没有匹配的标签。' : '发布文章时添加标签，会在这里统一管理。'}
            </EmptyState>
          </div>
        )}
        <nav className="flex justify-end gap-2" aria-label="标签目录分页">
          <Button
            variant="ghost"
            size="sm"
            disabled={busy || blocked || cursors.length === 1}
            onClick={() => setCursors(value => value.slice(0, -1))}
          >
            上一页标签
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy || blocked || !catalog.nextCursor}
            onClick={() => setCursors(value => [...value, catalog.nextCursor!])}
          >
            下一页标签
          </Button>
        </nav>
        <Dialog
          open={Boolean(action)}
          onOpenChange={value => {
            if (!value && !busy) setAction(null);
          }}
        >
          <DialogContent
            aria-labelledby="tag-action-title"
            aria-describedby="tag-action-description"
            showCloseButton={false}
            className="gap-0 p-0"
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onKeyDownCapture={guardComposition}
            onEscapeKeyDown={event => {
              if (busy || composing.current || isImeComposing(event)) event.preventDefault();
            }}
            onInteractOutside={event => {
              if (busy) event.preventDefault();
            }}
            onCloseAutoFocus={event => {
              event.preventDefault();
              actionTrigger.current?.focus();
            }}
            onOpenAutoFocus={event => {
              if (action?.kind === 'rename') {
                event.preventDefault();
                nameInput.current?.focus();
              }
            }}
          >
            <header className="flex shrink-0 items-start justify-between gap-3 border-b border-kb-line px-5 py-4">
              <DialogTitle id="tag-action-title" className="m-0 text-lg font-semibold">
                {action && actionTitles[action.kind]}
                {selected && ` · ${selected.tag.name}`}
              </DialogTitle>
              <Tooltip content="关闭">
                <IconButton
                  variant="ghost"
                  size="sm"
                  label="关闭标签管理"
                  icon={<X size={16} aria-hidden="true" />}
                  disabled={busy}
                  onClick={() => setAction(null)}
                />
              </Tooltip>
            </header>
            <DialogDescription id="tag-action-description" className="px-5 pt-3">
              修改先保存到文章发布草稿，重新发布后才会公开。
            </DialogDescription>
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
                    <div className="grid gap-3">
                      <Input
                        aria-label="搜索目标标签"
                        value={targetQuery}
                        onChange={event => {
                          setTargetQuery(event.target.value);
                          setTarget('');
                        }}
                        placeholder="名称或标签网址"
                      />
                      <Field label="合并到" description="文章中已有目标标签会自动去重。">
                        {props => (
                          <Select value={target} disabled={busy} onValueChange={setTarget}>
                            <SelectTrigger
                              {...props}
                              aria-label="合并到"
                              className="w-full"
                              onKeyDownCapture={guardComposition}
                            >
                              <SelectValue placeholder="选择已有标签" />
                            </SelectTrigger>
                            <SelectContent
                              onKeyDownCapture={guardComposition}
                              onEscapeKeyDown={event => {
                                if (composing.current || isImeComposing(event)) event.preventDefault();
                              }}
                            >
                              {targetTags
                                .filter(value => value.slug !== action.slug)
                                .map(value => (
                                  <SelectItem key={value.slug} value={value.slug}>
                                    {value.name}
                                  </SelectItem>
                                ))}
                            </SelectContent>
                          </Select>
                        )}
                      </Field>
                    </div>
                  )}
                  {action?.kind !== 'inspect' && (
                    <p className="m-0 text-sm leading-7 text-kb-fg-muted">
                      将修改本批 {selected.posts.length} 篇文章的发布草稿（共 {association.total}{' '}
                      篇关联）。已公开的版本保持原样，重新发布文章后才会生效。
                    </p>
                  )}
                  <div>
                    <h3 className="m-0 mb-2 text-sm font-medium">
                      {action?.kind === 'inspect' ? '使用这个标签的文章' : '本次涉及的文章'}
                    </h3>
                    <ul className="m-0 list-none divide-y divide-kb-line p-0">
                      {selected.posts.map(post => (
                        <li key={post.id} className="py-2 text-sm">
                          {post.sourceDocumentId ? (
                            <a
                              href={`/documents/${post.sourceDocumentId}`}
                              className="break-words text-kb-primary hover:underline"
                            >
                              {post.metadata.title}
                            </a>
                          ) : (
                            <span className="break-words">
                              {post.metadata.title} <span className="text-xs text-kb-fg-muted">· 来源已删除</span>
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <p className="text-sm leading-7 text-kb-fg-muted">这个标签已变化，请重新读取后再操作。</p>
              )}
            </div>
            <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-kb-line px-5 py-4">
              <Button variant="ghost" disabled={busy} onClick={() => setAction(null)}>
                取消
              </Button>
              {notice?.tone === 'error' && (
                <Button size="sm" disabled={busy || blocked} onClick={() => void refresh()}>
                  重新读取标签
                </Button>
              )}
              {action?.kind === 'inspect' && association.nextCursor && (
                <Button
                  disabled={busy || blocked}
                  onClick={() => {
                    if (!action || active.current) return;
                    active.current = true;
                    setBusy(true);
                    onBusyChange?.(true);
                    void readBatch(action.slug, association.nextCursor!)
                      .catch(error => setNotice({ tone: 'error', text: String(error) }))
                      .finally(() => {
                        active.current = false;
                        setBusy(false);
                        onBusyChange?.(false);
                      });
                  }}
                >
                  下一批关联文章
                </Button>
              )}
              {action?.kind !== 'inspect' && (
                <Button
                  variant="primary"
                  aria-busy={busy}
                  disabled={busy || blocked || !canSubmit}
                  onClick={() => void submit()}
                >
                  确认修改草稿
                </Button>
              )}
            </footer>
          </DialogContent>
        </Dialog>
      </section>
    </TooltipProvider>
  );
}
