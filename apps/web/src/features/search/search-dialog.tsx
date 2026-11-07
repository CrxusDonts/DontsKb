import './search-dialog.css';
import { CardsIcon, FileTextIcon, FunnelSimpleIcon, MagnifyingGlassIcon, XIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useBackendClient } from '../../app/providers';
import { Button } from '../../ui/button';
import { Combobox } from '../../ui/combobox';
import { DialogSurface } from '../../ui/dialog';
import { EmptyState } from '../../ui/empty-state';
import { Input } from '../../ui/input';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { pagePaths } from '../../ui/page-paths';
import { PagePicker } from '../../ui/page-picker';
import { Select } from '../../ui/select';
import { createDocumentApi, type DocumentApi } from '../documents/use-document';
import { createDocumentTagsApi, type DocumentTagsApi, workspaceTagsQueryKey } from '../documents/use-document-tags';
import { isUnnamedDocument, useDocumentDisplayTitle } from '../navigation/document-display-title';
import { useDocumentNavigation } from '../navigation/use-document-navigation';
import { flattenDocumentTree } from '../workspace/document-tree';
import { documentTreeQueryKey } from '../workspace/use-document-tree';

import { SearchSnippet } from './search-snippet';
import {
  type DocumentSearchApi,
  type DocumentSearchResult,
  type SearchResult,
  type SearchScope,
  searchResultKey,
  useDocumentSearch,
} from './use-document-search';

interface SearchDialogProps {
  workspaceId?: string | undefined;
  documentApi?: DocumentApi | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  open: boolean;
  query: string;
  api?: DocumentSearchApi | undefined;
  onOpen: () => void;
  onQueryChange: (query: string) => void;
  onClose: (options?: { clearQuery?: boolean }) => void;
  onOpenCapture?: ((captureId: string) => void | Promise<void>) | undefined;
  onOpenDocument: (documentId: string, blockId?: string) => void | Promise<void>;
}

const matchLabels = {
  title: '标题命中',
  tag: '标签命中',
  body: '正文命中',
  note: '备注命中',
  raw: '来源命中',
} as const;

export function SearchDialog({
  open,
  workspaceId,
  documentApi,
  tagsApi,
  query,
  api,
  onOpen,
  onQueryChange,
  onClose,
  onOpenDocument,
  onOpenCapture,
}: SearchDialogProps) {
  const displayTitle = useDocumentDisplayTitle();
  const titleId = `${useId().replaceAll(':', '')}-search-title`;
  const listboxId = `${titleId}-results`;
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const compositionRef = useRef(false);
  const [isComposing, setIsComposing] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [scope, setScope] = useState<SearchScope>('all');
  const [tag, setTag] = useState('');
  const [rootDocumentId, setRootDocumentId] = useState('');
  const [updatedRange, setUpdatedRange] = useState('all');
  const [updatedAfter, setUpdatedAfter] = useState<string | undefined>();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filters = {
    scope,
    ...(tag ? { tag } : {}),
    ...(rootDocumentId ? { rootDocumentId } : {}),
    ...(updatedAfter ? { updatedAfter } : {}),
  };
  const search = useDocumentSearch(open && !isComposing ? query : '', api, filters);
  const backend = useBackendClient();
  const documents = useMemo(() => documentApi ?? createDocumentApi(backend), [backend, documentApi]);
  const tags = useMemo(() => tagsApi ?? createDocumentTagsApi(backend), [backend, tagsApi]);
  const tree = useQuery({
    queryKey: documentTreeQueryKey,
    queryFn: () => documents.listDocumentTree(),
    enabled: open && workspaceId !== undefined,
    staleTime: 30_000,
  });
  const tagOptions = useQuery({
    queryKey: workspaceTagsQueryKey(''),
    queryFn: () => tags.listWorkspaceTags(),
    enabled: open && workspaceId !== undefined,
  });
  const navigation = useDocumentNavigation(workspaceId, open && query.trim().length === 0 && scope !== 'captures');
  const recentItems: readonly DocumentSearchResult[] = navigation.recent.map(item => ({
    ...item,
    type: 'document',
    snippet: item.previewText ?? '',
    sourceBlockId: null,
    matchedBy: 'title',
    score: 0,
  }));
  const showingRecent = query.trim().length === 0;
  const visibleItems = showingRecent ? (scope === 'captures' ? [] : recentItems) : search.items;
  const treeOptions = flattenDocumentTree(
    (tree.data ?? [])
      .filter(
        item =>
          workspaceId === undefined ||
          (item.workspaceId === undefined && item.ownerId === undefined) ||
          (item.ownerId ?? item.workspaceId) === workspaceId,
      )
      .map(item => ({
        ...item,
        displayTitle: displayTitle(item.id, item.title, item.previewText ?? '', item.workspaceId),
      })),
    new Set(),
  );
  const pathsByDocumentId = useMemo(() => {
    const items = tree.data ?? [];
    const byId = new Map(items.map(item => [item.id, item]));
    return new Map(
      items.map(item => {
        const names: string[] = [];
        const visited = new Set([item.id]);
        let parentId = item.parentId;
        while (parentId && !visited.has(parentId)) {
          visited.add(parentId);
          const parent = byId.get(parentId);
          if (!parent) break;
          names.unshift(displayTitle(parent.id, parent.title, parent.previewText ?? '', parent.workspaceId));
          parentId = parent.parentId;
        }
        return [item.id, names.join(' / ')] as const;
      }),
    );
  }, [tree.data, displayTitle]);
  const activeFilterCount = Number(Boolean(tag)) + Number(Boolean(rootDocumentId)) + Number(Boolean(updatedAfter));
  const selectedTagName = (tagOptions.data ?? []).find(item => item.normalizedName === tag)?.name ?? tag;
  const selectedRoot = treeOptions.find(item => item.id === rootDocumentId);
  const selectedRootTitle = selectedRoot?.displayTitle ?? selectedRoot?.title ?? '所选页面';

  useLayoutEffect(() => {
    if (open && !wasOpenRef.current) {
      returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      inputRef.current?.focus();
    } else if (!open && wasOpenRef.current) {
      returnFocusRef.current?.focus();
      returnFocusRef.current = null;
    }
    wasOpenRef.current = open;
  }, [open]);

  useEffect(() => {
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || compositionRef.current) {
        return;
      }
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLocaleLowerCase() === 'k') {
        event.preventDefault();
        if (open) {
          inputRef.current?.focus();
        } else {
          onOpen();
        }
        return;
      }
      if (open && event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [onClose, onOpen, open]);

  useEffect(() => {
    setActiveIndex(-1);
  }, [query, scope, tag, rootDocumentId, updatedAfter]);

  useEffect(() => {
    setActiveIndex(current => (current < visibleItems.length ? current : -1));
  }, [visibleItems.length]);

  useEffect(() => {
    if (activeIndex >= 0) {
      optionRefs.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [activeIndex]);

  const openResult = (item: SearchResult) => {
    if (hasQuery && search.isUpdating) return;
    onClose({ clearQuery: false });
    if (item.type === 'capture') void onOpenCapture?.(item.captureId);
    else void onOpenDocument(item.documentId, item.sourceBlockId ?? undefined);
  };

  const onDialogKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Tab') {
      return;
    }
    const focusable = Array.from(
      dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]',
      ) ?? [],
    ).filter(element => element.tabIndex >= 0);
    const first = focusable[0];
    const last = focusable.at(-1);
    if (first === undefined || last === undefined) {
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const onInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (isComposing || event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (visibleItems.length === 0 || (hasQuery && search.isUpdating)) {
        return;
      }
      event.preventDefault();
      setActiveIndex(current => {
        if (current < 0) {
          return event.key === 'ArrowDown' ? 0 : visibleItems.length - 1;
        }
        return event.key === 'ArrowDown'
          ? (current + 1) % visibleItems.length
          : (current - 1 + visibleItems.length) % visibleItems.length;
      });
      return;
    }
    if (event.key === 'Enter' && activeIndex >= 0) {
      const item = visibleItems[activeIndex];
      if (item !== undefined) {
        event.preventDefault();
        openResult(item);
      }
    }
  };

  if (!open) {
    return null;
  }

  const activeOptionId = activeIndex < 0 ? undefined : `${listboxId}-option-${activeIndex}`;
  const hasQuery = search.normalizedQuery.length > 0;

  return (
    <div
      className="search-dialog-backdrop fixed inset-0 z-[80] flex items-start justify-center bg-[var(--overlay-scrim)] px-4 pt-[min(12dvh,6rem)] pb-4 backdrop-blur-[1px] max-sm:px-2 max-sm:pt-4"
      onPointerDown={event => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <DialogSurface
        ref={dialogRef}
        className="search-dialog flex max-h-[82dvh] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl border surface-modal p-0 text-foreground max-sm:max-h-[calc(100dvh-2rem)]"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onDialogKeyDown}
      >
        <div className="search-dialog-input flex shrink-0 items-center gap-3 border-b border-subtle px-5 py-4 text-muted focus-within:border-strong [&>input]:min-h-10 [&>input]:min-w-0 [&>input]:flex-1 [&>input]:border-0 [&>input]:bg-transparent [&>input]:text-base [&>input]:text-foreground [&>input]:outline-none [&>input]:placeholder:text-subtle max-sm:px-4">
          <h2 className="sr-only" id={titleId}>
            搜索知识库
          </h2>
          <MagnifyingGlassIcon aria-hidden="true" size={18} />
          <Input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label="搜索页面和卡片"
            aria-autocomplete="list"
            aria-expanded={visibleItems.length > 0}
            aria-controls={visibleItems.length > 0 ? listboxId : undefined}
            aria-activedescendant={activeOptionId}
            aria-busy={search.isPending || search.isLoadingMore}
            autoComplete="off"
            placeholder="搜索页面、卡片或关键词…"
            value={query}
            onChange={event => onQueryChange(event.currentTarget.value)}
            onKeyDown={onInputKeyDown}
            onCompositionStart={() => {
              compositionRef.current = true;
              setIsComposing(true);
            }}
            onCompositionEnd={() => {
              compositionRef.current = false;
              setIsComposing(false);
            }}
          />
          <Button
            variant="ghost"
            className="search-dialog-close min-h-10 shrink-0 gap-1 px-2"
            type="button"
            aria-label="关闭搜索"
            onClick={() => onClose()}
          >
            <XIcon aria-hidden="true" size={18} />
            <span className="search-close-hint text-[0.8125rem] text-subtle max-sm:hidden">Esc</span>
          </Button>
        </div>

        <div className="search-dialog-scroll min-h-0 flex-1 overflow-y-auto">
          <div
            className="search-scope flex shrink-0 gap-1 border-b border-subtle px-4 py-2 [&>button]:min-h-9 pointer-coarse:[&>button]:min-h-11 [&>button]:border-transparent [&>button]:bg-transparent [&>button]:text-muted [&>button[aria-pressed=true]]:bg-selected [&>button[aria-pressed=true]]:text-accent"
            role="group"
            aria-label="搜索范围"
          >
            {(
              [
                ['all', '全部'],
                ['documents', '页面'],
                ['captures', '卡片'],
              ] as const
            ).map(([value, label]) => (
              <Button
                key={value}
                type="button"
                aria-pressed={scope === value}
                onClick={() => {
                  setScope(value);
                  if (value === 'captures') {
                    setTag('');
                    setRootDocumentId('');
                  }
                }}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="search-filter-summary flex min-h-12 shrink-0 items-center gap-2 border-b border-subtle px-4 py-2 text-[0.8125rem] text-muted [&>span]:min-w-0 [&>span]:truncate max-sm:[&>span]:hidden">
            <Button
              className="search-filter-toggle min-h-8 border-transparent bg-transparent px-2 text-[0.8125rem] aria-expanded:bg-selected aria-expanded:text-accent"
              type="button"
              aria-expanded={filtersOpen}
              aria-controls={`${titleId}-filters`}
              onClick={() => setFiltersOpen(value => !value)}
            >
              <FunnelSimpleIcon aria-hidden="true" size={16} />
              筛选{activeFilterCount ? `（${activeFilterCount}）` : ''}
            </Button>
            {activeFilterCount ? (
              <div
                className="search-active-filters flex min-w-0 flex-1 gap-1 overflow-x-auto [&>button]:min-h-8 pointer-coarse:[&>button]:min-h-11 [&>button]:max-w-56 [&>button]:shrink-0 [&>button]:truncate [&>button]:bg-selected [&>button]:px-2 [&>button]:text-[0.8125rem] [&>button]:text-accent"
                aria-label="已启用筛选"
              >
                {tag ? (
                  <Button type="button" aria-label={`移除标签筛选：${selectedTagName}`} onClick={() => setTag('')}>
                    标签：{selectedTagName} <XIcon aria-hidden="true" size={12} />
                  </Button>
                ) : null}
                {rootDocumentId ? (
                  <Button
                    type="button"
                    aria-label={`移除页面范围：${selectedRootTitle}`}
                    onClick={() => setRootDocumentId('')}
                  >
                    范围：{selectedRootTitle} <XIcon aria-hidden="true" size={12} />
                  </Button>
                ) : null}
                {updatedAfter ? (
                  <Button
                    type="button"
                    aria-label="移除更新时间筛选"
                    onClick={() => {
                      setUpdatedRange('all');
                      setUpdatedAfter(undefined);
                    }}
                  >
                    {updatedRange === '7' ? '最近 7 天' : '最近 30 天'} <XIcon aria-hidden="true" size={12} />
                  </Button>
                ) : null}
              </div>
            ) : (
              <span>标签和页面范围仅筛选页面 · 更新时间适用全部</span>
            )}
          </div>

          {!filtersOpen ? null : (
            <div
              className="search-filters grid max-h-[32dvh] shrink-0 grid-cols-1 overflow-y-auto gap-3 border-b border-subtle bg-surface px-5 py-4 sm:grid-cols-3 [&>label]:grid [&>label]:min-w-0 [&>label]:gap-2 [&>label]:text-[0.8125rem] [&>label]:font-medium [&>label]:text-muted [&>button]:justify-self-start [&>button]:text-[0.8125rem] sm:[&>button]:col-span-3"
              id={`${titleId}-filters`}
            >
              <label>
                标签
                <Combobox disabled={scope === 'captures'} aria-label="筛选标签" value={tag} onValueChange={setTag}>
                  <option value="">全部标签</option>
                  {tag && !(tagOptions.data ?? []).some(item => item.normalizedName === tag) ? (
                    <option value={tag}>所选标签已不可用（{tag}）</option>
                  ) : null}
                  {(tagOptions.data ?? []).map(item => (
                    <option key={item.normalizedName} value={item.normalizedName}>
                      {item.name}
                    </option>
                  ))}
                </Combobox>
              </label>
              <label>
                页面范围
                <PagePicker
                  disabled={scope === 'captures'}
                  aria-label="筛选页面子树"
                  value={rootDocumentId}
                  onValueChange={setRootDocumentId}
                >
                  <option value="">整个知识库</option>
                  {rootDocumentId && !treeOptions.some(item => item.id === rootDocumentId) ? (
                    <option value={rootDocumentId}>所选页面已不可用</option>
                  ) : null}
                  {treeOptions.map(item => (
                    <option key={item.id} value={item.id}>
                      {pagePaths(treeOptions).find(page => page.id === item.id)?.title ?? item.title}（含子页面）
                    </option>
                  ))}
                </PagePicker>
              </label>
              <label>
                更新时间
                <Select
                  aria-label="筛选更新时间"
                  value={updatedRange}
                  onValueChange={value => {
                    setUpdatedRange(value);
                    setUpdatedAfter(
                      value === 'all' ? undefined : new Date(Date.now() - Number(value) * 86_400_000).toISOString(),
                    );
                  }}
                >
                  <option value="all">全部时间</option>
                  <option value="7">最近 7 天</option>
                  <option value="30">最近 30 天</option>
                </Select>
              </label>
              {tag || rootDocumentId || updatedAfter ? (
                <Button
                  type="button"
                  onClick={() => {
                    setTag('');
                    setRootDocumentId('');
                    setUpdatedRange('all');
                    setUpdatedAfter(undefined);
                  }}
                >
                  清除筛选
                </Button>
              ) : null}
            </div>
          )}
          <div className="search-dialog-body min-h-32 px-2 py-3">
            {!hasQuery && scope !== 'captures' && navigation.error !== null ? (
              <div
                className="search-dialog-error mx-2 my-2 rounded-xl border border-subtle bg-panel p-4 text-sm text-danger [&>p]:mt-0 [&>p]:mb-3 [&>button]:min-h-9 pointer-coarse:[&>button]:min-h-11 [&>button]:text-[0.8125rem]"
                role="alert"
              >
                <p>最近访问暂时不可用。</p>
                <Button type="button" onClick={() => navigation.retry()}>
                  重试最近访问
                </Button>
              </div>
            ) : !hasQuery && scope !== 'captures' && navigation.isLoading ? (
              <LoadingPlaceholder label="正在加载最近访问" list compact />
            ) : !hasQuery && visibleItems.length === 0 ? (
              <p className="search-dialog-hint m-0 px-3 py-3 text-[0.8125rem] leading-6 text-muted">
                {scope === 'captures' ? '输入关键词搜索卡片。' : '输入标题、标签或正文关键词。暂无最近访问页面。'}
              </p>
            ) : hasQuery && search.isPending ? (
              <LoadingPlaceholder label="正在搜索" list compact />
            ) : search.error !== null && visibleItems.length === 0 ? (
              <div
                className="search-dialog-error mx-2 my-2 rounded-xl border border-subtle bg-panel p-4 text-sm text-danger [&>p]:mt-0 [&>p]:mb-3 [&>button]:min-h-9 pointer-coarse:[&>button]:min-h-11 [&>button]:text-[0.8125rem]"
                role="alert"
              >
                <p>搜索暂时不可用。</p>
                <Button
                  type="button"
                  aria-label="重试搜索"
                  onClick={() => {
                    inputRef.current?.focus();
                    search.retry();
                  }}
                >
                  重试
                </Button>
              </div>
            ) : visibleItems.length === 0 ? (
              <EmptyState icon={<MagnifyingGlassIcon size={24} />}>没有找到相关内容。</EmptyState>
            ) : (
              <>
                {!hasQuery ? (
                  <p className="search-dialog-hint m-0 px-3 py-3 text-[0.8125rem] leading-6 text-muted">
                    最近访问{activeFilterCount ? ' · 当前筛选将在输入关键词后生效' : ' · 输入关键词后可应用筛选'}
                  </p>
                ) : null}
                {hasQuery && search.isUpdating ? (
                  <p className="search-dialog-hint m-0 px-3 py-3 text-[0.8125rem] leading-6 text-muted" role="status">
                    {search.error !== null ? '更新失败，以下为上次结果' : '正在更新结果…'}
                  </p>
                ) : null}
                {hasQuery ? (
                  <p className="search-result-group">
                    搜索结果{' '}
                    <span>
                      {visibleItems.length}
                      {search.hasMore ? '+' : ''}
                    </span>
                  </p>
                ) : null}
                <div
                  aria-busy={hasQuery && search.isUpdating}
                  className="search-results grid gap-1"
                  id={listboxId}
                  role="listbox"
                  aria-label={hasQuery ? '搜索结果' : '最近访问'}
                >
                  {visibleItems.map((item, index) => (
                    <Button
                      ref={element => {
                        optionRefs.current[index] = element;
                      }}
                      className="search-result scroll-my-2 w-full min-w-0 justify-start gap-3 rounded-lg border-transparent bg-transparent px-3 py-3 text-left font-normal hover:bg-hover aria-selected:bg-selected aria-selected:text-foreground pointer-coarse:min-h-14"
                      id={`${listboxId}-option-${index}`}
                      key={searchResultKey(item)}
                      type="button"
                      role="option"
                      disabled={hasQuery && search.isUpdating}
                      tabIndex={-1}
                      aria-selected={index === activeIndex}
                      onPointerDown={event => event.preventDefault()}
                      onPointerMove={() => setActiveIndex(index)}
                      onClick={() => openResult(item)}
                    >
                      <span className="search-result-icon mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-panel text-muted">
                        {item.type === 'capture' ? (
                          <CardsIcon aria-hidden="true" size={18} />
                        ) : (
                          <FileTextIcon aria-hidden="true" size={18} />
                        )}
                      </span>
                      <span className="search-result-copy grid min-w-0 flex-1 gap-1">
                        {item.type === 'document' && pathsByDocumentId.get(item.documentId) ? (
                          <span className="search-result-path truncate text-[0.8125rem] leading-5 text-subtle">
                            {pathsByDocumentId.get(item.documentId)}
                          </span>
                        ) : null}
                        <span className="search-result-title truncate text-sm font-medium leading-6 text-foreground">
                          <SearchSnippet
                            text={
                              item.type === 'document'
                                ? displayTitle(item.documentId, item.title, item.snippet, workspaceId)
                                : item.title
                            }
                            query={search.normalizedQuery}
                          />
                          {item.type === 'document' && isUnnamedDocument(item.title) ? (
                            <span className="ml-2 text-[0.8125rem] font-normal text-muted">未命名</span>
                          ) : null}
                        </span>
                        <span className="search-result-snippet line-clamp-2 break-words text-[0.8125rem] leading-5 text-muted empty:hidden">
                          <SearchSnippet text={item.snippet} query={search.normalizedQuery} />
                        </span>
                      </span>
                      {hasQuery ? (
                        <span className="search-result-match self-start whitespace-nowrap pt-1 text-[0.8125rem] text-subtle">
                          {hasQuery
                            ? `${item.type === 'capture' ? '卡片' : '页面'} · ${matchLabels[item.matchedBy]}`
                            : '最近访问'}
                        </span>
                      ) : null}
                    </Button>
                  ))}
                </div>
                {search.error === null ? null : (
                  <div
                    className="search-dialog-error mx-2 my-2 rounded-xl border border-subtle bg-panel p-4 text-sm text-danger [&>p]:mt-0 [&>p]:mb-3 [&>button]:min-h-9 pointer-coarse:[&>button]:min-h-11 [&>button]:text-[0.8125rem]"
                    role="alert"
                  >
                    <p>{search.isUpdating ? '搜索暂时不可用。' : '无法加载更多结果。'}</p>
                    <Button
                      type="button"
                      aria-label="重试搜索"
                      onClick={() => {
                        inputRef.current?.focus();
                        search.retry();
                      }}
                    >
                      重试
                    </Button>
                  </div>
                )}
                {!search.hasMore ? null : (
                  <Button
                    className="search-load-more mx-auto mt-3 flex min-h-9 border-transparent bg-transparent text-[0.8125rem] text-muted"
                    type="button"
                    disabled={search.isLoadingMore}
                    onClick={() => {
                      inputRef.current?.focus();
                      search.loadMore();
                    }}
                  >
                    {search.isLoadingMore ? '正在加载…' : '更多结果'}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
        <footer className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-subtle bg-surface px-5 py-3 text-[0.8125rem] text-muted">
          <span>↑ ↓ 选择</span>
          <span>Enter 打开</span>
          <span className="ml-auto">Esc 关闭</span>
        </footer>
      </DialogSurface>
    </div>
  );
}
