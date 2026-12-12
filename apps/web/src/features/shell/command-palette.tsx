import { extractPlainText } from '@dontskb/editor';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '@dontskb/ui/kit/button';
import { CommandDialog, CommandGroup, CommandInput, CommandItem, CommandList } from '@dontskb/ui/kit/command';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { QueryClientContext, useQuery } from '@tanstack/react-query';
import { Check, FileText, Inbox, Plus } from 'lucide-react';
import { useContext, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { useMediaQuery } from '../../ui/use-media-query';
import {
  countDocumentCharacters,
  type DocumentSnapshot,
  formatDocumentAncestorPath,
} from '../documents/document-contract';
import { documentPaths, orderDocumentTreeSiblings } from '../documents/document-tree';
import {
  createDocumentTagsApi,
  type DocumentTagsApi,
  workspaceTagsQueryKey,
} from '../documents/tags/use-document-tags';
import { createDocumentApi, type DocumentApi } from '../documents/use-document';
import { useDocumentTree } from '../documents/use-document-tree';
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
import { CommandPaletteFilterBar, CommandPalettePreview, startOfUpdatedRange } from './command-palette-panels';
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
  const tree = useDocumentTree(documents, { workspaceId, enabled: open && workspaceId !== undefined });
  const tagOptions = useQuery({
    queryKey: workspaceTagsQueryKey(''),
    queryFn: () => tags.listWorkspaceTags(),
    enabled: open && workspaceId !== undefined,
  });
  const navigation = useDocumentNavigation(workspaceId, open && query.trim().length === 0 && scope !== 'captures');
  const trimmedQuery = query.trim();
  const showingRecent = trimmedQuery.length === 0;
  const visibleItems = useMemo<readonly SearchResult[]>(() => {
    if (!showingRecent) return search.items;
    if (scope === 'captures') return [];
    return navigation.recent.slice(0, 6).map<DocumentSearchResult>(item => ({
      ...item,
      type: 'document',
      snippet: item.previewText ?? '',
      sourceBlockId: null,
      matchedBy: 'title',
      score: 0,
    }));
  }, [showingRecent, scope, search.items, navigation.recent]);
  const treeById = useMemo(
    () => new Map(open ? tree.items.map(item => [item.id, item] as const) : []),
    [open, tree.items],
  );
  const pathsByDocumentId = useMemo(() => {
    const paths = new Map<string, string>();
    if (!open) return paths;
    for (const item of visibleItems) {
      if (item.type !== 'document' || paths.has(item.documentId)) continue;
      const path = formatDocumentAncestorPath(treeById, item.documentId, parent =>
        displayTitle(parent.id, parent.title, parent.previewText ?? '', parent.ownerId),
      );
      paths.set(item.documentId, path);
    }
    return paths;
  }, [open, visibleItems, treeById, displayTitle]);
  const treeOptions = useMemo(() => {
    if (!open || !filtersOpen || scope === 'captures') return [];
    const paths = documentPaths(
      tree.items,
      item => displayTitle(item.id, item.title, item.previewText ?? '', item.ownerId),
      orderDocumentTreeSiblings,
    );
    return [...paths.values()];
  }, [open, filtersOpen, scope, tree.items, displayTitle]);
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

  const showPreview = useMediaQuery('(min-width: 640px)', true);
  const previewDocumentId = activeResult?.type === 'document' ? activeResult.documentId : undefined;
  const cachedPreviewSnapshot = previewDocumentId
    ? queryClient?.getQueryData<DocumentSnapshot>(queryKeys.documents.detail(previewDocumentId))
    : undefined;
  const previewQuery = useQuery({
    queryKey: queryKeys.documents.detail(previewDocumentId ?? ''),
    queryFn: ({ signal }) => documents.getDocument(previewDocumentId!, signal),
    enabled: open && showPreview && previewDocumentId !== undefined && cachedPreviewSnapshot === undefined,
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
    () => (previewSnapshot ? countDocumentCharacters(previewSnapshot.content) : undefined),
    [previewSnapshot],
  );

  const clearFilters = () => {
    setTag('');
    setRootDocumentId('');
    setUpdatedRange('all');
    setUpdatedAfter(undefined);
  };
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
    const hint = item.type === 'document' ? pathsByDocumentId.get(item.documentId) : undefined;
    return (
      <CommandItem
        key={key}
        value={key}
        {...(hint ? { hint } : {})}
        disabled={hasQuery && search.isUpdating}
        onSelect={() => openResult(item)}
      >
        {item.type === 'document' ? <FileText aria-hidden="true" /> : <Inbox aria-hidden="true" />}
        {hasQuery && <span className="sr-only">{item.type === 'document' ? '页面' : '卡片'}</span>}
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span data-search-title className="truncate">
            <SearchSnippet text={title} query={query} />
            {item.type === 'document' && isUnnamedDocument(item.title) ? (
              <span className="ml-2 text-[11px] text-kb-fg-faint">未命名</span>
            ) : null}
          </span>
          {item.snippet && (
            <span data-search-snippet className="line-clamp-2 text-[12px] text-kb-fg-muted">
              <SearchSnippet text={item.snippet} query={query} compact />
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
        setActiveValue('');
        const run = pendingCommand.current;
        if (!run) return;
        pendingCommand.current = null;
        // 先卸下命令面板的焦点限制，再交给命令可能打开的新弹层。
        run();
      }}
      commandProps={{
        label: '搜索页面、卡片或命令',
        shouldFilter: false,
        value: activeValue,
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
        onKeyDown={event => {
          // Home and End edit the query. ArrowUp and ArrowDown navigate the results.
          if (event.key === 'Home' || event.key === 'End') event.stopPropagation();
        }}
        onClear={
          query && !isComposing
            ? () => {
                onQueryChange('');
                setActiveValue('');
                focusInput();
              }
            : undefined
        }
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
      <CommandPaletteFilterBar
        scope={scope}
        onScopeChange={value => {
          setScope(value);
          if (value !== 'documents') {
            setTag('');
            setRootDocumentId('');
          }
        }}
        filtersOpen={filtersOpen}
        onFiltersOpenChange={setFiltersOpen}
        activeFilterCount={activeFilterCount}
        tag={tag}
        onTagChange={value => {
          setTag(value);
          if (value) setScope('documents');
        }}
        tagOptions={tagOptions.data ?? []}
        rootDocumentId={rootDocumentId}
        onRootDocumentIdChange={value => {
          setRootDocumentId(value);
          if (value) setScope('documents');
        }}
        treeOptions={treeOptions}
        updatedRange={updatedRange}
        onUpdatedRangeChange={value => {
          setUpdatedRange(value);
          setUpdatedAfter(value === 'all' ? undefined : startOfUpdatedRange(Number(value)));
        }}
        onClearFilters={clearFilters}
      />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <CommandList className="min-w-0 flex-1" aria-busy={search.isUpdating || search.isLoadingMore}>
          {showingRecent ? (
            <>
              {scope !== 'captures' && (
                <CommandGroup heading="最近访问">
                  {navigation.isLoading && (
                    <p role="status" className="px-3 text-kb-fg-muted">
                      <Spinner className="me-1.5 align-middle" />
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
                  <Spinner className="me-1.5 align-middle" />
                  正在搜索
                </p>
              )}
              {visibleItems.length > 0 && (
                <CommandGroup heading={scope === 'all' ? '搜索结果' : scope === 'documents' ? '页面' : '卡片'}>
                  {visibleItems.map(renderResult)}
                </CommandGroup>
              )}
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
                <>
                  <p className="px-4 py-5 text-center text-kb-fg-muted">没有找到相关内容</p>
                  {(scope !== 'all' || activeFilterCount > 0) && (
                    <CommandItem
                      value="search-all"
                      onSelect={() => {
                        setScope('all');
                        clearFilters();
                        focusInput();
                      }}
                    >
                      在全部内容中搜索
                    </CommandItem>
                  )}
                </>
              )}
              {search.hasMore && !search.error && (
                <CommandItem
                  value="load-more"
                  disabled={search.isLoadingMore}
                  onSelect={() => {
                    search.loadMore();
                    focusInput();
                  }}
                >
                  {search.isLoadingMore && <Spinner />}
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
                      onSelect={() => {
                        pendingCommand.current = command.run;
                        onOpenChange(false);
                      }}
                    >
                      {command.label}
                      {command.checked && <Check aria-label="当前外观" className="ml-auto text-kb-amber" />}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ) : null;
          })}
        </CommandList>

        <CommandPalettePreview
          query={trimmedQuery}
          activeCommand={activeCommand}
          activeResult={activeResult}
          pathsByDocumentId={pathsByDocumentId}
          workspaceId={workspaceId}
          displayTitle={displayTitle}
          previewSnapshot={previewSnapshot}
          previewText={previewText}
          previewCharCount={previewCharCount}
          onPeekDocument={
            onPeekDocument
              ? (docId, blockId) => {
                  pendingCommand.current = () => onPeekDocument(docId, blockId);
                  onOpenChange(false);
                }
              : undefined
          }
        />
      </div>
      {showQuickCreate && (
        <div className="flex shrink-0 items-center border-t-[0.5px] border-kb-hairline bg-transparent px-3 py-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full justify-start gap-2 rounded-kb-ribbon text-kb-ink hover:bg-kb-well hover:text-kb-ink"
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
