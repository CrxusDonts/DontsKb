import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Input } from '@dontskb/ui/kit/input';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Hash, Merge, MoreHorizontal, Pencil, RefreshCw, Search, Tag, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { EmptyState } from '../../ui/empty-state';
import { Field } from '../../ui/field';
import { InlineNotice } from '../../ui/inline-notice';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { BlogApiError, type BlogPostRecord, type BlogTagPage, createBlogApi } from './blog-api';
import { type BlogTagAction, BlogTagActionDialog } from './blog-tag-action-dialog';

export function BlogTagManager({
  onPostsChange,
  blocked = false,
  enabled = true,
  onBusyChange,
}: {
  onPostsChange: (posts: BlogPostRecord[]) => void;
  blocked?: boolean;
  enabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const client = useBackendClient();
  const api = useMemo(() => createBlogApi(client), [client]);
  const [catalog, setCatalog] = useState<BlogTagPage>({ items: [], total: 0, nextCursor: null });
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [readingCatalog, setReadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState('');
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [association, setAssociation] = useState<{ items: BlogPostRecord[]; total: number; nextCursor: string | null }>(
    { items: [], total: 0, nextCursor: null },
  );
  const [batchCursor, setBatchCursor] = useState<string | undefined>();
  const tags = catalog.items.map(value => ({
    tag: { name: value.name, slug: value.slug },
    names: value.names,
    count: value.count,
    posts: association.items,
  }));
  const [query, setQuery] = useState('');
  const [requestedCursor, setRequestedCursor] = useState<string | undefined>();
  const [batchAttempt, setBatchAttempt] = useState(0);
  const [readingBatch, setReadingBatch] = useState(false);
  const [batchError, setBatchError] = useState('');
  const [action, setAction] = useState<BlogTagAction | null>(null);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [targetQuery, setTargetQuery] = useState('');
  const [targetTags, setTargetTags] = useState<BlogTagPage['items'] | null>(null);
  const [targetError, setTargetError] = useState('');
  const [targetAttempt, setTargetAttempt] = useState(0);

  useEffect(() => {
    if (action?.kind !== 'merge') return;
    const controller = new AbortController();
    setTargetTags(null);
    setTargetError('');
    void api
      .tags({ q: targetQuery }, controller.signal)
      .then(page => {
        if (!controller.signal.aborted) setTargetTags(page.items);
      })
      .catch(error => {
        if (!controller.signal.aborted) setTargetError(error instanceof Error ? error.message : '无法查找目标标签');
      });
    return () => {
      controller.abort();
    };
  }, [api, action?.kind, targetQuery, targetAttempt]);

  const [busy, setBusy] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'error' | 'success' } | null>(null);
  const active = useRef(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const actionTrigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (action?.kind === 'rename' && !busy) nameInput.current?.focus();
  }, [action, busy]);

  const [selectedTag, setSelectedTag] = useState<(typeof tags)[number] | undefined>();
  const selected = selectedTag ? { ...selectedTag, posts: association.items } : undefined;
  const directoryCursor = cursors.at(-1);

  const readCatalog = useCallback(
    async (signal?: AbortSignal) => {
      const page = await api.tags(
        {
          ...(query.trim() ? { q: query.trim() } : {}),
          ...(directoryCursor ? { cursor: directoryCursor } : {}),
        },
        signal,
      );
      if (signal?.aborted) return;
      if (!page.items.length && directoryCursor) setCursors(old => old.slice(0, -1));
      else {
        setCatalog(page);
        setCatalogLoaded(true);
      }
      setCatalogError('');
    },
    [api, query, directoryCursor],
  );

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setReadingCatalog(true);
    setCatalogError('');
    void readCatalog(controller.signal)
      .catch(error => {
        if (!controller.signal.aborted) setCatalogError(error instanceof Error ? error.message : '无法读取标签');
      })
      .finally(() => {
        if (!controller.signal.aborted) setReadingCatalog(false);
      });
    return () => {
      controller.abort();
    };
  }, [readCatalog, enabled]);

  const readBatch = useCallback(
    async (slug: string, cursor?: string, signal?: AbortSignal) => {
      const page = await api.posts({ tag: slug, limit: 100, ...(cursor ? { cursor } : {}) }, signal);
      if (signal?.aborted) return;
      setAssociation(page);
      setBatchCursor(cursor);
      setBatchError('');
    },
    [api],
  );

  useEffect(() => {
    if (!action) return;
    const controller = new AbortController();
    setReadingBatch(true);
    setBatchError('');
    void readBatch(action.slug, requestedCursor, controller.signal)
      .catch(error => {
        if (!controller.signal.aborted) setBatchError(error instanceof Error ? error.message : '无法读取关联文章');
      })
      .finally(() => {
        if (!controller.signal.aborted) setReadingBatch(false);
      });
    return () => controller.abort();
  }, [action, requestedCursor, readBatch, batchAttempt]);

  const replacement =
    action?.kind === 'rename'
      ? { name: name.trim(), slug: action.slug }
      : (targetTags?.find(value => value.slug === target) ?? null);
  const canSubmit = Boolean(
    !needsRefresh &&
      !readingBatch &&
      !batchError &&
      selected &&
      selected.posts.length > 0 &&
      action?.kind !== 'inspect' &&
      (action?.kind === 'remove' ||
        (replacement &&
          (action?.kind !== 'rename' ||
            (replacement.name && (selected.names.length > 1 || replacement.name !== selected.tag.name))))),
  );

  const start = (kind: BlogTagAction['kind'], slug: string) => {
    if (active.current || blocked) return;
    actionTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setNotice(needsRefresh ? { tone: 'error', text: '请先重新读取标签，核对上次修改结果后再继续。' } : null);
    setName(tags.find(value => value.tag.slug === slug)?.tag.name ?? '');
    setTarget('');
    setTargetQuery('');
    setSelectedTag(tags.find(value => value.tag.slug === slug));
    setAssociation({ items: [], total: 0, nextCursor: null });
    setRequestedCursor(undefined);
    setBatchCursor(undefined);
    setAction({ kind, slug });
  };

  const refresh = async () => {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setNotice(null);
    try {
      await readCatalog();
      if (action) await readBatch(action.slug, batchError ? requestedCursor : batchCursor);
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
      onPostsChange(changed);
      setNeedsRefresh(false);
      await readCatalog();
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

  const catalogPending = readingCatalog || (busy && !action);
  const feedback = notice && <InlineNotice tone={notice.tone}>{notice.text}</InlineNotice>;
  const filtered = tags.filter(value =>
    [value.tag.slug, ...value.names].some(text =>
      text.normalize('NFKC').toLocaleLowerCase().includes(query.trim().normalize('NFKC').toLocaleLowerCase()),
    ),
  );
  const displayedTags = filtered.length > 0 ? filtered : catalogPending && tags.length > 0 ? tags : [];

  return (
    <TooltipProvider>
      <section className="min-w-0" aria-labelledby="blog-tags-heading">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 id="blog-tags-heading" className="m-0 font-kb-ui text-[18px] font-semibold text-kb-ink">
              文章标签
            </h3>
            <p className="mt-1 mb-0 text-[13px] leading-relaxed text-pretty text-kb-ink-2">
              集中整理文章发布草稿中的标签。修改后需要重新发布相关文章。
            </p>
          </div>
          <Button
            size="sm"
            variant="ghost"
            aria-busy={busy && !action}
            disabled={blocked || readingCatalog || busy}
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
            className="kb-glass-panel grid items-end gap-3 rounded-kb-panel p-4 min-[540px]:grid-cols-[minmax(0,1fr)_auto]"
          >
            <Field label="搜索标签" className="[&>label]:text-[12.5px] [&>label]:font-medium [&>label]:text-kb-ink">
              {props => (
                <div className="relative flex items-center">
                  <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 text-kb-ink-3" />
                  <Input
                    {...props}
                    type="search"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="pl-8"
                    value={query}
                    disabled={busy}
                    placeholder="名称或标签网址"
                    onChange={event => {
                      setQuery(event.target.value);
                      setCursors([undefined]);
                    }}
                  />
                </div>
              )}
            </Field>
            <span className="kb-tabular inline-flex h-[36px] items-center gap-1.5 rounded-full border-0 bg-kb-well px-3 text-[12px] text-kb-ink-2">
              {catalogLoaded && !catalogError ? `${catalog.total} 个标签` : catalogPending ? '正在读取' : '读取失败'}
              {catalogLoaded && catalogPending && <Spinner label="正在读取标签" />}
            </span>
          </search>
        </div>
        {!catalogLoaded && catalogPending ? (
          <LoadingPlaceholder list compact label="正在读取标签…" />
        ) : !catalogLoaded && catalogError ? (
          <InlineNotice tone="error">{catalogError}</InlineNotice>
        ) : (
          <>
            {catalogError && (
              <div className="mb-3">
                <InlineNotice tone="error">{catalogError}</InlineNotice>
              </div>
            )}
            {displayedTags.length ? (
              <ul
                className={cn(
                  'kb-glass-panel m-0 mb-4 list-none overflow-hidden rounded-kb-panel p-0 transition-opacity',
                  catalogPending && 'opacity-60',
                )}
                aria-label="文章标签"
              >
                {displayedTags.map(value => (
                  <li
                    key={value.tag.slug}
                    className="relative flex min-w-0 flex-wrap items-center justify-between gap-3 px-[18px] py-3.5 transition-colors hover:bg-kb-well/45 after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-[18px] after:h-[0.5px] after:bg-kb-hairline last:after:hidden"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Hash size={15} aria-hidden="true" className="shrink-0 text-kb-ink-2" />
                        <h4 className="m-0 break-words text-[14px] font-semibold text-kb-ink">{value.tag.name}</h4>
                        <code className="rounded-full border-0 bg-kb-well px-2.5 py-0.5 font-kb-mono text-[11px] text-kb-ink-2">
                          {value.tag.slug}
                        </code>
                        {value.names.length > 1 && <Badge tone="warning">存在不同名称，可重命名统一</Badge>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="kb-tabular rounded-full border-0 bg-kb-well/80 px-2.5 text-[12px] hover:bg-kb-well"
                        aria-label={`关联文章 ${value.tag.name}`}
                        onClick={() => start('inspect', value.tag.slug)}
                      >
                        {value.count} 篇文章
                      </Button>
                      <div className="hidden items-center gap-1 sm:inline-flex">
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
                      <div className="sm:hidden">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <IconButton
                              variant="ghost"
                              size="sm"
                              label={`更多操作 ${value.tag.name}`}
                              icon={<MoreHorizontal size={15} aria-hidden="true" />}
                              disabled={blocked || (busy && !action)}
                            />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => start('rename', value.tag.slug)}>
                              <Pencil size={14} aria-hidden="true" />
                              重命名标签
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => start('merge', value.tag.slug)}>
                              <Merge size={14} aria-hidden="true" />
                              合并标签
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="text-kb-danger focus:text-kb-danger"
                              onSelect={() => start('remove', value.tag.slug)}
                            >
                              <Trash2 size={14} aria-hidden="true" />
                              移除标签
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div
                className={cn(
                  'kb-glass-panel mb-4 rounded-kb-panel p-4 transition-opacity',
                  catalogPending && 'opacity-60',
                )}
              >
                <EmptyState icon={<Tag size={24} />}>
                  {query.trim() ? '没有匹配的标签。' : '发布文章时添加标签，会在这里统一管理。'}
                </EmptyState>
              </div>
            )}
          </>
        )}
        <nav className="flex justify-end gap-2" aria-label="标签目录分页">
          <Button
            variant="ghost"
            size="sm"
            disabled={readingCatalog || busy || blocked || cursors.length === 1}
            onClick={() => setCursors(value => value.slice(0, -1))}
          >
            上一页标签
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={readingCatalog || busy || blocked || !!catalogError || !catalog.nextCursor}
            onClick={() => setCursors(value => [...value, catalog.nextCursor!])}
          >
            下一页标签
          </Button>
        </nav>
        <BlogTagActionDialog
          action={action}
          selected={selected}
          associationTotal={association.total}
          associationNextCursor={association.nextCursor}
          busy={busy}
          blocked={blocked}
          needsRefresh={needsRefresh}
          readingBatch={readingBatch}
          batchError={batchError}
          notice={notice}
          feedback={feedback}
          name={name}
          onNameChange={setName}
          nameInput={nameInput}
          actionTrigger={actionTrigger}
          target={target}
          onTargetChange={setTarget}
          targetQuery={targetQuery}
          onTargetQueryChange={setTargetQuery}
          targetTags={targetTags}
          targetError={targetError}
          onRetryTargetLookup={() => setTargetAttempt(value => value + 1)}
          canSubmit={canSubmit}
          onClose={() => setAction(null)}
          onRetryBatch={() => setBatchAttempt(value => value + 1)}
          onRefresh={() => void refresh()}
          onNextBatch={() => {
            if (association.nextCursor) setRequestedCursor(association.nextCursor);
          }}
          onSubmit={() => void submit()}
        />
      </section>
    </TooltipProvider>
  );
}
