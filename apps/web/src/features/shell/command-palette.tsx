import { extractPlainText } from '@dontskb/editor';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { CommandDialog, CommandGroup, CommandInput, CommandItem, CommandList } from '@dontskb/ui/kit/command';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { QueryClientContext, useQuery } from '@tanstack/react-query';
import { Check, Eye, FileText, Inbox, ListFilter, Plus, Terminal } from 'lucide-react';
import { useContext, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { isImeComposing } from '../../ui/ime';
import { PagePicker } from '../../ui/page-picker';
import type { DocumentSnapshot } from '../documents/document-contract';
import {
  createDocumentTagsApi,
  type DocumentTagsApi,
  workspaceTagsQueryKey,
} from '../documents/tags/use-document-tags';
import { createDocumentApi, type DocumentApi } from '../documents/use-document';
import { isUnnamedDocument, useDocumentDisplayTitle } from '../navigation/document-display-title';
import { useDocumentNavigation } from '../navigation/use-document-navigation';
import { SearchSnippet } from '../search/search-snippet';
import {
  type DocumentSearchApi,
  type DocumentSearchResult,
  type SearchResult,
  type SearchScope,
  searchResultKey,
  useDocumentSearch,
} from '../search/use-document-search';
import { flattenDocumentTree } from '../workspace/tree/document-tree';
import { documentTreeQueryKey } from '../workspace/tree/use-document-tree';
export interface PaletteCommand {
  id: string;
  label: string;
  group: '创建' | '前往' | '外观' | '帮助';
  shortcut?: string;
  keywords?: string[];
  run: () => void;
  checked?: boolean;
}
export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: string;
  onQueryChange: (query: string) => void;
  workspaceId?: string | undefined;
  searchApi?: DocumentSearchApi | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  documentApi?: DocumentApi | undefined;
  onOpenDocument: (documentId: string, blockId?: string) => void | Promise<void>;
  onOpenCapture?: ((captureId: string) => void | Promise<void>) | undefined;
  onCreatePageWithTitle?: ((title: string) => void | Promise<void>) | undefined;
  onPeekDocument?: ((documentId: string, blockId?: string) => void) | undefined;
  commands: ReadonlyArray<PaletteCommand>;
}

const previewDateFormatter = new Intl.DateTimeFormat('zh-CN', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function formatPreviewTime(value: string | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return previewDateFormatter.format(date);
}

export function CommandPalette({
  open,
  onOpenChange,
  query,
  onQueryChange,
  workspaceId,
  searchApi,
  tagsApi,
  documentApi,
  onOpenDocument,
  onOpenCapture,
  onCreatePageWithTitle,
  onPeekDocument,
  commands,
}: CommandPaletteProps) {
  const queryClient = useContext(QueryClientContext);
  const displayTitle = useDocumentDisplayTitle();
  const inputRef = useRef<HTMLInputElement>(null);
  const compositionRef = useRef(false);
  const pendingCommand = useRef<(() => void) | null>(null);
  const [isComposing, setIsComposing] = useState(false);
  const [scope, setScope] = useState<SearchScope>('all');
  const [tag, setTag] = useState('');
  const [rootDocumentId, setRootDocumentId] = useState('');
  const [updatedRange, setUpdatedRange] = useState('all');
  const [updatedAfter, setUpdatedAfter] = useState<string | undefined>();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [activeValue, setActiveValue] = useState('');
  const filters = {
    scope,
    ...(tag ? { tag } : {}),
    ...(rootDocumentId ? { rootDocumentId } : {}),
    ...(updatedAfter ? { updatedAfter } : {}),
  };
  const search = useDocumentSearch(open && !isComposing ? query : '', searchApi, filters);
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
  const recentItems: readonly DocumentSearchResult[] = navigation.recent.slice(0, 6).map(item => ({
    ...item,
    type: 'document',
    snippet: item.previewText ?? '',
    sourceBlockId: null,
    matchedBy: 'title',
    score: 0,
  }));
  const trimmedQuery = query.trim();
  const showingRecent = trimmedQuery.length === 0;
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

  const hasQuery = trimmedQuery.length > 0;
  const matchedCommands = commands.filter(
    command =>
      !hasQuery ||
      [command.label, ...(command.keywords ?? [])].some(text =>
        text.toLocaleLowerCase().includes(trimmedQuery.toLocaleLowerCase()),
      ),
  );
  const hasExactDocumentTitleMatch = visibleItems.some(
    item => item.type === 'document' && item.title.trim().toLocaleLowerCase() === trimmedQuery.toLocaleLowerCase(),
  );
  const showQuickCreate =
    onCreatePageWithTitle !== undefined &&
    hasQuery &&
    scope !== 'captures' &&
    !search.isPending &&
    !search.isUpdating &&
    !hasExactDocumentTitleMatch;

  const activeResult = useMemo(() => {
    const matched = visibleItems.find(item => searchResultKey(item) === activeValue);
    if (matched) return matched;
    if (activeValue.startsWith('command:') || activeValue.startsWith('create-page:')) return null;
    return visibleItems[0] ?? null;
  }, [activeValue, visibleItems]);

  const activeCommand = useMemo(
    () =>
      activeValue.startsWith('command:')
        ? (matchedCommands.find(command => `command:${command.id}` === activeValue) ?? null)
        : null,
    [activeValue, matchedCommands],
  );

  const previewDocumentId = activeResult?.type === 'document' ? activeResult.documentId : undefined;
  const cachedPreviewSnapshot = previewDocumentId
    ? queryClient?.getQueryData<DocumentSnapshot>(queryKeys.documents.detail(previewDocumentId))
    : undefined;
  const previewQuery = useQuery({
    queryKey: queryKeys.documents.detail(previewDocumentId ?? ''),
    queryFn: ({ signal }) => documents.getDocument(previewDocumentId!, signal),
    enabled:
      open && previewDocumentId !== undefined && cachedPreviewSnapshot === undefined && documentApi !== undefined,
    staleTime: 30_000,
    retry: false,
  });
  const previewSnapshot = cachedPreviewSnapshot ?? previewQuery.data;
  const previewText = useMemo(() => {
    if (!previewSnapshot) return undefined;
    const plain = extractPlainText(previewSnapshot.content).trim();
    if (!plain) return '';
    return plain.length > 260 ? `${plain.slice(0, 260)}…` : plain;
  }, [previewSnapshot]);
  const previewCharCount = useMemo(
    () =>
      previewSnapshot ? Array.from(extractPlainText(previewSnapshot.content).replace(/\s/g, '')).length : undefined,
    [previewSnapshot],
  );

  const focusInput = () => inputRef.current?.focus();
  const openResult = (item: SearchResult) => {
    if (compositionRef.current || (hasQuery && search.isUpdating)) return;
    if (item.type === 'capture') void onOpenCapture?.(item.captureId);
    else void onOpenDocument(item.documentId, item.sourceBlockId ?? undefined);
    onOpenChange(false);
  };
  const renderResult = (item: SearchResult) => {
    const key = searchResultKey(item);
    const title =
      item.type === 'document' ? displayTitle(item.documentId, item.title, item.snippet, workspaceId) : item.title;
    return (
      <CommandItem
        key={key}
        value={key}
        {...(item.type === 'document' && pathsByDocumentId.get(item.documentId)
          ? { hint: pathsByDocumentId.get(item.documentId)! }
          : {})}
        disabled={hasQuery && search.isUpdating}
        onMouseEnter={() => setActiveValue(key)}
        onSelect={() => openResult(item)}
      >
        {item.type === 'document' ? <FileText aria-hidden="true" /> : <Inbox aria-hidden="true" />}
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span data-search-title className="truncate">
            <SearchSnippet text={title} query={query} />
            {item.type === 'document' && isUnnamedDocument(item.title) ? (
              <span className="ml-2 text-[11px] text-kb-fg-faint">未命名</span>
            ) : null}
          </span>
          {item.snippet && (
            <span data-search-snippet className="line-clamp-2 text-[12px] text-kb-fg-muted">
              <SearchSnippet text={item.snippet} query={query} />
            </span>
          )}
        </span>
        {hasQuery && (
          <span className="shrink-0 text-[11px] text-kb-fg-faint">
            {{ title: '标题', body: '正文', tag: '标签', note: '备注', raw: '来源' }[item.matchedBy]}
          </span>
        )}
      </CommandItem>
    );
  };
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="命令面板"
      onEscapeKeyDown={event => {
        if (compositionRef.current || isImeComposing(event)) event.preventDefault();
      }}
      onCloseAutoFocus={() => {
        const run = pendingCommand.current;
        if (!run) return;
        pendingCommand.current = null;
        // 先卸下命令面板的焦点限制，再交给命令可能打开的新弹层。
        run();
      }}
      commandProps={{
        label: '搜索页面、卡片或命令',
        shouldFilter: false,
        onValueChange: setActiveValue,
        onKeyDownCapture: event => {
          if (compositionRef.current || isImeComposing(event)) {
            event.stopPropagation();
          }
        },
      }}
      footer="↑↓ 选择 · Enter 打开 · Esc 关闭"
    >
      <CommandInput
        ref={inputRef}
        aria-label="搜索页面、卡片或命令"
        placeholder="搜索页面、卡片或命令"
        value={query}
        onValueChange={onQueryChange}
        aria-busy={search.isPending || search.isLoadingMore}
        onCompositionStart={() => {
          compositionRef.current = true;
          setIsComposing(true);
        }}
        onCompositionEnd={() => {
          compositionRef.current = false;
          setIsComposing(false);
        }}
      />
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-kb-line px-3 py-2">
        <Segmented
          size="sm"
          aria-label="搜索范围"
          value={scope}
          options={[
            { value: 'all', label: '全部' },
            { value: 'documents', label: '页面' },
            { value: 'captures', label: '卡片' },
          ]}
          onValueChange={value => {
            setScope(value);
            if (value === 'captures') {
              setTag('');
              setRootDocumentId('');
            }
          }}
        />
        {scope === 'documents' && (
          <Popover open={filtersOpen} onOpenChange={setFiltersOpen}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="sm">
                <ListFilter size={14} aria-hidden="true" />
                筛选{activeFilterCount > 0 && <Badge>{activeFilterCount}</Badge>}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="grid gap-3 p-3" onKeyDown={event => event.stopPropagation()}>
              <label className="grid gap-1">
                标签
                <Select
                  value={tag ? `tag:${tag}` : 'all-tags'}
                  onValueChange={value => setTag(value === 'all-tags' ? '' : value.slice(4))}
                >
                  <SelectTrigger aria-label="筛选标签">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all-tags">全部标签</SelectItem>
                    {tag && !(tagOptions.data ?? []).some(item => item.normalizedName === tag) && (
                      <SelectItem value={`tag:${tag}`}>所选标签已不可用（{tag}）</SelectItem>
                    )}
                    {(tagOptions.data ?? []).map(item => (
                      <SelectItem key={item.normalizedName} value={`tag:${item.normalizedName}`}>
                        {item.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="grid gap-1">
                页面范围
                <PagePicker aria-label="筛选页面子树" value={rootDocumentId} onValueChange={setRootDocumentId}>
                  <option value="">整个知识库</option>
                  {rootDocumentId && !treeOptions.some(item => item.id === rootDocumentId) && (
                    <option value={rootDocumentId}>所选页面已不可用</option>
                  )}
                  {treeOptions.map(item => (
                    <option key={item.id} value={item.id}>
                      {[pathsByDocumentId.get(item.id), item.displayTitle ?? item.title].filter(Boolean).join(' / ')}
                      （含子页面）
                    </option>
                  ))}
                </PagePicker>
              </label>
              <label className="grid gap-1">
                更新时间
                <Select
                  value={updatedRange}
                  onValueChange={value => {
                    setUpdatedRange(value);
                    setUpdatedAfter(
                      value === 'all' ? undefined : new Date(Date.now() - Number(value) * 86_400_000).toISOString(),
                    );
                  }}
                >
                  <SelectTrigger aria-label="筛选更新时间">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部时间</SelectItem>
                    <SelectItem value="7">最近 7 天</SelectItem>
                    <SelectItem value="30">最近 30 天</SelectItem>
                  </SelectContent>
                </Select>
              </label>
              {activeFilterCount > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setTag('');
                    setRootDocumentId('');
                    setUpdatedRange('all');
                    setUpdatedAfter(undefined);
                  }}
                >
                  清除筛选
                </Button>
              )}
            </PopoverContent>
          </Popover>
        )}
      </div>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <CommandList className="min-w-0 flex-1" aria-busy={search.isUpdating || search.isLoadingMore}>
          {showingRecent ? (
            <>
              {scope !== 'captures' && (
                <CommandGroup heading="最近访问">
                  {navigation.isLoading && (
                    <p role="status" className="px-3 text-kb-fg-muted">
                      正在加载最近访问
                    </p>
                  )}
                  {navigation.error ? (
                    <div role="alert" className="px-3 text-kb-fg-muted">
                      最近访问暂时不可用
                      <Button size="sm" variant="ghost" onClick={navigation.retry}>
                        重试最近访问
                      </Button>
                    </div>
                  ) : (
                    visibleItems.map(renderResult)
                  )}
                  {!navigation.isLoading && !navigation.error && !visibleItems.length && (
                    <p className="px-3 text-kb-fg-muted">暂无最近访问页面</p>
                  )}
                </CommandGroup>
              )}
              {scope === 'captures' && <p className="px-4 text-kb-fg-muted">输入关键词搜索卡片</p>}
            </>
          ) : (
            <>
              {search.isPending && (
                <p role="status" className="px-4 text-kb-fg-muted">
                  正在搜索
                </p>
              )}
              {(['document', 'capture'] as const).map(type => {
                const items = visibleItems.filter(item => item.type === type);
                return items.length > 0 ? (
                  <CommandGroup key={type} heading={type === 'document' ? '页面' : '卡片'}>
                    {items.map(renderResult)}
                  </CommandGroup>
                ) : null;
              })}
              {search.error && (
                <CommandItem
                  value="retry-search"
                  onSelect={() => {
                    search.retry();
                    focusInput();
                  }}
                >
                  <span role="alert">搜索失败 · 重试</span>
                </CommandItem>
              )}
              {!search.isPending && !search.error && !visibleItems.length && !matchedCommands.length && (
                <p className="px-4 py-5 text-center text-kb-fg-muted">没有找到相关内容</p>
              )}
              {search.hasMore && (
                <CommandItem
                  value="load-more"
                  disabled={search.isLoadingMore}
                  onSelect={() => {
                    search.loadMore();
                    focusInput();
                  }}
                >
                  加载更多结果
                </CommandItem>
              )}
            </>
          )}
          {(['创建', '前往', '外观', '帮助'] as const).map(group => {
            const items = matchedCommands.filter(command => command.group === group);
            return items.length > 0 ? (
              <CommandGroup key={group} heading={group}>
                {items.map(command => {
                  const commandValue = `command:${command.id}`;
                  return (
                    <CommandItem
                      key={command.id}
                      value={commandValue}
                      {...(command.shortcut ? { shortcut: command.shortcut } : {})}
                      onMouseEnter={() => setActiveValue(commandValue)}
                      onSelect={() => {
                        pendingCommand.current = command.run;
                        onOpenChange(false);
                      }}
                    >
                      {command.label}
                      {command.checked && <Check aria-label="当前外观" className="ml-auto" />}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ) : null;
          })}
        </CommandList>

        <aside
          data-command-preview
          aria-label="结果预览"
          className="hidden w-[240px] shrink-0 flex-col gap-2.5 overflow-y-auto border-l border-kb-line bg-kb-subtle/35 p-3.5 text-[12.5px] text-kb-fg sm:flex"
        >
          {activeCommand ? (
            <div className="flex flex-col gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-kb-fg-faint">
                <Terminal size={12} aria-hidden="true" />
                {activeCommand.group}
              </span>
              <p className="m-0 font-semibold text-kb-fg">{activeCommand.label}</p>
              {activeCommand.shortcut && (
                <span className="text-[11.5px] text-kb-fg-muted">快捷键：{activeCommand.shortcut}</span>
              )}
            </div>
          ) : activeResult?.type === 'document' ? (
            <div className="flex min-h-0 flex-1 flex-col gap-2">
              <div className="flex items-center gap-1.5 text-[11px] text-kb-fg-faint">
                <FileText size={12} aria-hidden="true" className="shrink-0" />
                <span className="truncate">{pathsByDocumentId.get(activeResult.documentId) || '个人空间'}</span>
              </div>
              <p className="m-0 text-[13.5px] leading-snug font-semibold break-words text-kb-fg">
                {displayTitle(activeResult.documentId, activeResult.title, activeResult.snippet, workspaceId)}
              </p>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] tabular-nums text-kb-fg-faint">
                {previewCharCount !== undefined && <span>{previewCharCount.toLocaleString('zh-CN')} 字</span>}
                {formatPreviewTime(previewSnapshot?.updatedAt ?? activeResult.updatedAt) && (
                  <span>更新于 {formatPreviewTime(previewSnapshot?.updatedAt ?? activeResult.updatedAt)}</span>
                )}
              </div>
              <p className="m-0 line-clamp-8 flex-1 whitespace-pre-wrap leading-relaxed text-kb-fg-muted">
                {previewText !== undefined
                  ? previewText || '此页面暂无内容'
                  : activeResult.snippet || '选中后按 Enter 打开完整页面'}
              </p>
              {onPeekDocument && (
                <div className="pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs text-kb-primary"
                    onClick={() => {
                      const docId = activeResult.documentId;
                      const blockId = activeResult.sourceBlockId ?? undefined;
                      pendingCommand.current = () => onPeekDocument(docId, blockId);
                      onOpenChange(false);
                    }}
                  >
                    <Eye size={13} aria-hidden="true" />
                    就地预览
                  </Button>
                </div>
              )}
            </div>
          ) : activeResult?.type === 'capture' ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5 text-[11px] text-kb-fg-faint">
                <Inbox size={12} aria-hidden="true" className="shrink-0" />
                <span>收集卡片</span>
              </div>
              <p className="m-0 text-[13.5px] leading-snug font-semibold break-words text-kb-fg">
                {activeResult.title || '未命名卡片'}
              </p>
              {formatPreviewTime(activeResult.updatedAt) && (
                <span className="text-[11px] tabular-nums text-kb-fg-faint">
                  更新于 {formatPreviewTime(activeResult.updatedAt)}
                </span>
              )}
              <p className="m-0 line-clamp-8 whitespace-pre-wrap leading-relaxed text-kb-fg-muted">
                {activeResult.snippet || activeResult.sourceUrl || '打开查看完整收集内容'}
              </p>
            </div>
          ) : (
            <div className="flex flex-1 flex-col justify-center text-center text-[12px] text-kb-fg-faint">
              <p className="m-0">选择页面、卡片或命令以查看摘要预览</p>
            </div>
          )}
        </aside>
      </div>
      {showQuickCreate && (
        <div className="flex shrink-0 items-center border-t border-kb-line bg-kb-surface/80 px-3 py-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full justify-start gap-2 text-kb-primary hover:bg-kb-tint hover:text-kb-tint-fg"
            onClick={() => {
              if (compositionRef.current) return;
              const titleToCreate = trimmedQuery;
              pendingCommand.current = () => {
                void onCreatePageWithTitle(titleToCreate);
              };
              onOpenChange(false);
            }}
          >
            <Plus size={14} aria-hidden="true" />
            <span className="truncate">新建页面「{trimmedQuery}」</span>
          </Button>
        </div>
      )}
    </CommandDialog>
  );
}
