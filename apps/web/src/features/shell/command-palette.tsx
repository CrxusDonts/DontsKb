import { isImeComposing } from '../../ui/ime';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { CommandDialog, CommandGroup, CommandInput, CommandItem, CommandList } from '@dontskb/ui/kit/command';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { useQuery } from '@tanstack/react-query';
import { Check, FileText, Inbox, ListFilter } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { PagePicker } from '../../ui/page-picker';
import { createDocumentApi, type DocumentApi } from '../documents/use-document';
import {
  createDocumentTagsApi,
  type DocumentTagsApi,
  workspaceTagsQueryKey,
} from '../documents/tags/use-document-tags';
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
  commands: ReadonlyArray<PaletteCommand>;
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
  commands,
}: CommandPaletteProps) {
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

  const hasQuery = query.trim().length > 0;
  const matchedCommands = commands.filter(
    command =>
      !hasQuery ||
      [command.label, ...(command.keywords ?? [])].some(text =>
        text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
      ),
  );
  const focusInput = () => inputRef.current?.focus();
  const openResult = (item: SearchResult) => {
    if (compositionRef.current || (hasQuery && search.isUpdating)) return;
    if (item.type === 'capture') void onOpenCapture?.(item.captureId);
    else void onOpenDocument(item.documentId, item.sourceBlockId ?? undefined);
    onOpenChange(false);
  };
  const renderResult = (item: SearchResult) => {
    const title =
      item.type === 'document' ? displayTitle(item.documentId, item.title, item.snippet, workspaceId) : item.title;
    return (
      <CommandItem
        key={searchResultKey(item)}
        value={searchResultKey(item)}
        {...(item.type === 'document' && pathsByDocumentId.get(item.documentId)
          ? { hint: pathsByDocumentId.get(item.documentId)! }
          : {})}
        disabled={hasQuery && search.isUpdating}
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
      <CommandList aria-busy={search.isUpdating || search.isLoadingMore}>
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
              {items.map(command => (
                <CommandItem
                  key={command.id}
                  value={`command:${command.id}`}
                  {...(command.shortcut ? { shortcut: command.shortcut } : {})}
                  onSelect={() => {
                    pendingCommand.current = command.run;
                    onOpenChange(false);
                  }}
                >
                  {command.label}
                  {command.checked && <Check aria-label="当前外观" className="ml-auto" />}
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null;
        })}
      </CommandList>
    </CommandDialog>
  );
}
