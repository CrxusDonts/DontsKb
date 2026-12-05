import { backendData } from '@dontskb/api-client';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Input } from '@dontskb/ui/kit/input';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { useQuery } from '@tanstack/react-query';
import { Eye, FileText, Hash, LayoutGrid, List, Plus, Search, X } from 'lucide-react';
import { useContext, useMemo, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { useAccountId } from '../auth/account-scope';
import { formatDocumentAncestorPath, formatRelativeDocumentDate } from '../documents/document-contract';
import { PeekDocumentContext } from '../documents/peek-document-context';
import {
  createDocumentTagsApi,
  type DocumentTag,
  type DocumentTagsApi,
  workspaceTagsQueryKey,
} from '../documents/tags/use-document-tags';
import { useDocumentDisplayTitle } from '../navigation/document-display-title';
import type { DocumentTreeItem } from './tree/document-tree';

export interface AllDocsSummaryItem {
  id: string;
  title: string;
  updatedAt?: string | undefined;
  revision?: number | undefined;
}

export interface AllDocsDataApi {
  listDocuments(signal?: AbortSignal): Promise<readonly AllDocsSummaryItem[]>;
  listTagDocuments(tagId: string, signal?: AbortSignal): Promise<readonly AllDocsSummaryItem[]>;
}

export interface AllDocsViewProps {
  items: readonly DocumentTreeItem[];
  treePending: boolean;
  treeError: Error | null;
  retryTree: () => void;
  activeTag?: string | undefined;
  onTagChange: (tag: string | undefined) => void;
  creating?: boolean | undefined;
  onCreate: () => void;
  onOpenDocument: (documentId: string) => void | Promise<void>;
  onPrefetchDocument?: ((documentId: string) => void) | undefined;
  onPeekDocument?: ((documentId: string) => void) | undefined;
  tagsApi?: DocumentTagsApi | undefined;
  allDocsApi?: AllDocsDataApi | undefined;
}

type SortMode = 'updated' | 'title';
type ViewMode = 'list' | 'grid';

const viewModeStorageKey = 'dontskb:all-docs-view-mode';

function readInitialViewMode(): ViewMode {
  try {
    return window.localStorage.getItem(viewModeStorageKey) === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
}

export function AllDocsView({
  items,
  treePending,
  treeError,
  retryTree,
  activeTag,
  onTagChange,
  creating = false,
  onCreate,
  onOpenDocument,
  onPrefetchDocument,
  onPeekDocument,
  tagsApi: providedTagsApi,
  allDocsApi: providedAllDocsApi,
}: AllDocsViewProps) {
  const backendClient = useBackendClient();
  const accountId = useAccountId();
  const peekContext = useContext(PeekDocumentContext);
  const openPeek = onPeekDocument ?? peekContext?.openPeek;
  const displayTitle = useDocumentDisplayTitle();
  const workspaceId = accountId ?? items[0]?.ownerId;

  const [keyword, setKeyword] = useState('');
  const [sortBy, setSortBy] = useState<SortMode>('updated');
  const [viewMode, setViewMode] = useState<ViewMode>(readInitialViewMode);

  const tagsApi = useMemo(
    () => providedTagsApi ?? createDocumentTagsApi(backendClient),
    [backendClient, providedTagsApi],
  );

  const dataApi = useMemo<AllDocsDataApi>(
    () =>
      providedAllDocsApi ?? {
        async listDocuments(signal) {
          const result = await backendClient.GET('/api/v1/documents', {
            params: { query: { limit: 100 } },
            ...(signal === undefined ? {} : { signal }),
          });
          return backendData(result).map(doc => ({
            id: doc.id,
            title: doc.title,
            updatedAt: doc.updatedAt,
            revision: doc.revision,
          }));
        },
        async listTagDocuments(tagId, signal) {
          const result = await backendClient.GET('/api/v1/tags/{id}/documents', {
            params: { path: { id: tagId }, query: { limit: 100 } },
            ...(signal === undefined ? {} : { signal }),
          });
          return backendData(result).map(doc => ({
            id: doc.id,
            title: doc.title,
            updatedAt: doc.updatedAt,
            revision: doc.revision,
          }));
        },
      },
    [backendClient, providedAllDocsApi],
  );

  const workspaceTagsQuery = useQuery({
    queryKey: workspaceTagsQueryKey(''),
    queryFn: () => tagsApi.listWorkspaceTags(),
    staleTime: 30_000,
  });

  const workspaceTags: readonly DocumentTag[] = workspaceTagsQuery.data ?? [];
  const normalizedActiveTag = activeTag?.trim().toLocaleLowerCase() || undefined;
  const matchedTag = useMemo(
    () =>
      normalizedActiveTag
        ? workspaceTags.find(
            tag =>
              tag.normalizedName === normalizedActiveTag ||
              tag.name.toLocaleLowerCase() === normalizedActiveTag ||
              tag.id === activeTag,
          )
        : undefined,
    [activeTag, normalizedActiveTag, workspaceTags],
  );

  const recentDocsQuery = useQuery({
    queryKey: queryKeys.documents.allDocsList(workspaceId),
    queryFn: ({ signal }) => dataApi.listDocuments(signal),
    enabled: normalizedActiveTag === undefined,
    staleTime: 30_000,
    retry: false,
  });

  const tagDocsQuery = useQuery({
    queryKey: queryKeys.documents.allDocsTag(matchedTag?.id ?? normalizedActiveTag ?? '', workspaceId),
    queryFn: ({ signal }) => dataApi.listTagDocuments(matchedTag!.id!, signal),
    enabled: Boolean(normalizedActiveTag && matchedTag?.id),
    staleTime: 30_000,
    retry: false,
  });

  const changeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      window.localStorage.setItem(viewModeStorageKey, mode);
    } catch {
      // 存储受限时保留本次会话视图状态。
    }
  };

  const treeById = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);

  const pathById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      map.set(
        item.id,
        formatDocumentAncestorPath(
          treeById,
          item.id,
          parent => displayTitle(parent.id, parent.title, parent.previewText ?? '', workspaceId),
          '个人空间',
        ),
      );
    }
    return map;
  }, [displayTitle, items, treeById, workspaceId]);

  const mergedDocs = useMemo(() => {
    if (normalizedActiveTag) {
      if (!matchedTag?.id) return [];
      return (tagDocsQuery.data ?? []).map(doc => {
        const treeItem = treeById.get(doc.id);
        return {
          id: doc.id,
          title: displayTitle(doc.id, doc.title, treeItem?.previewText ?? '', workspaceId),
          rawTitle: doc.title,
          path: pathById.get(doc.id) ?? '个人空间',
          updatedAt: doc.updatedAt,
          revision: doc.revision ?? treeItem?.revision,
        };
      });
    }

    const byId = new Map<
      string,
      {
        id: string;
        title: string;
        rawTitle: string;
        path: string;
        updatedAt?: string | undefined;
        revision?: number | undefined;
      }
    >();

    for (const doc of recentDocsQuery.data ?? []) {
      const treeItem = treeById.get(doc.id);
      byId.set(doc.id, {
        id: doc.id,
        title: displayTitle(doc.id, doc.title, treeItem?.previewText ?? '', workspaceId),
        rawTitle: doc.title,
        path: pathById.get(doc.id) ?? '个人空间',
        updatedAt: doc.updatedAt,
        revision: doc.revision ?? treeItem?.revision,
      });
    }

    for (const item of items) {
      if (byId.has(item.id)) continue;
      byId.set(item.id, {
        id: item.id,
        title: displayTitle(item.id, item.title, item.previewText ?? '', workspaceId),
        rawTitle: item.title,
        path: pathById.get(item.id) ?? '个人空间',
        updatedAt: undefined,
        revision: item.revision,
      });
    }

    return [...byId.values()];
  }, [
    displayTitle,
    items,
    matchedTag,
    normalizedActiveTag,
    pathById,
    recentDocsQuery.data,
    tagDocsQuery.data,
    treeById,
    workspaceId,
  ]);

  const filteredDocs = useMemo(() => {
    const query = keyword.trim().toLocaleLowerCase();
    const matched = query
      ? mergedDocs.filter(
          doc =>
            doc.title.toLocaleLowerCase().includes(query) ||
            doc.rawTitle.toLocaleLowerCase().includes(query) ||
            doc.path.toLocaleLowerCase().includes(query),
        )
      : mergedDocs;

    return [...matched].sort((left, right) => {
      if (sortBy === 'title') {
        const compare = left.title.localeCompare(right.title, 'zh-CN');
        return compare !== 0 ? compare : left.id.localeCompare(right.id);
      }
      const leftTime = left.updatedAt ? Date.parse(left.updatedAt) : Number.NEGATIVE_INFINITY;
      const rightTime = right.updatedAt ? Date.parse(right.updatedAt) : Number.NEGATIVE_INFINITY;
      if (rightTime !== leftTime) return rightTime - leftTime;
      return left.title.localeCompare(right.title, 'zh-CN');
    });
  }, [keyword, mergedDocs, sortBy]);

  const isLoading = normalizedActiveTag
    ? workspaceTagsQuery.isPending || (Boolean(matchedTag?.id) && tagDocsQuery.isPending)
    : filteredDocs.length === 0 && (treePending || recentDocsQuery.isPending);

  const activeError = normalizedActiveTag
    ? (workspaceTagsQuery.error ?? tagDocsQuery.error)
    : treeError && recentDocsQuery.error;
  const missingTag = Boolean(
    normalizedActiveTag && !workspaceTagsQuery.isPending && !workspaceTagsQuery.error && !matchedTag,
  );
  const isTruncated = normalizedActiveTag
    ? (tagDocsQuery.data?.length ?? 0) >= 100
    : (recentDocsQuery.data?.length ?? 0) >= 100;
  const now = new Date();

  return (
    <div className="mx-auto box-border w-full max-w-[1040px] px-4 pt-5 pb-12 font-kb-ui text-kb-fg sm:px-6 sm:pt-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="m-0 font-kb-serif text-[26px] font-[650] tracking-[-0.015em]">全部文档</h1>
            {activeTag && (
              <Badge tone="primary" className="gap-1 py-0.5 pr-1 pl-2 text-xs">
                <Hash size={11} aria-hidden="true" />
                <span>{matchedTag?.name ?? activeTag}</span>
                <button
                  type="button"
                  aria-label="清除标签筛选"
                  onClick={() => onTagChange(undefined)}
                  className="inline-grid size-4 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-inherit hover:bg-kb-surface/70"
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </Badge>
            )}
          </div>
          <p className="mt-1.5 mb-0 text-[13px] text-kb-fg-muted">
            {isLoading ? '正在整理知识库文档…' : missingTag ? '未找到对应标签' : `共 ${filteredDocs.length} 篇文档`}
          </p>
        </div>

        <Button
          aria-label={creating ? '正在创建…' : undefined}
          variant="primary"
          disabled={creating}
          aria-busy={creating}
          onClick={onCreate}
        >
          <Plus size={15} aria-hidden="true" />
          新建页面
        </Button>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2.5 sm:mt-6">
        <div className="relative min-w-0 flex-1 sm:min-w-[200px]">
          <Search
            size={14}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-kb-fg-faint"
          />
          <Input
            type="search"
            aria-label="筛选文档"
            placeholder="按标题或路径筛选…"
            value={keyword}
            onChange={event => setKeyword(event.currentTarget.value)}
            className="pl-8"
          />
        </div>

        <Segmented
          size="sm"
          aria-label="排序方式"
          value={sortBy}
          options={[
            { value: 'updated', label: '最近更新' },
            { value: 'title', label: '按标题' },
          ]}
          onValueChange={setSortBy}
        />

        <div
          className="hidden items-center rounded-kb-control bg-kb-subtle/75 p-0.5 sm:inline-flex"
          role="group"
          aria-label="视图模式"
        >
          <IconButton
            label="列表视图"
            aria-pressed={viewMode === 'list'}
            icon={<List size={15} aria-hidden="true" />}
            className={cn(
              'size-7 rounded-kb-menu-item',
              viewMode === 'list' && 'bg-kb-surface text-kb-fg shadow-kb-card',
            )}
            onClick={() => changeViewMode('list')}
          />
          <IconButton
            label="卡片视图"
            aria-pressed={viewMode === 'grid'}
            icon={<LayoutGrid size={15} aria-hidden="true" />}
            className={cn(
              'size-7 rounded-kb-menu-item',
              viewMode === 'grid' && 'bg-kb-surface text-kb-fg shadow-kb-card',
            )}
            onClick={() => changeViewMode('grid')}
          />
        </div>
      </div>

      {workspaceTags.length > 0 && (
        <div
          className="mt-4 flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:overflow-visible sm:pb-0"
          role="group"
          aria-label="按标签筛选"
        >
          <button
            type="button"
            aria-pressed={!normalizedActiveTag}
            onClick={() => onTagChange(undefined)}
            className={cn(
              'h-7 shrink-0 cursor-pointer rounded-kb-menu-item border-0 px-2.5 text-xs transition-[background-color,color,box-shadow] duration-(--kb-dur-fast)',
              !normalizedActiveTag
                ? 'bg-kb-primary font-medium text-kb-on-primary shadow-xs'
                : 'bg-kb-surface text-kb-fg-muted shadow-kb-card hover:text-kb-fg hover:shadow-kb-surface',
            )}
          >
            全部
          </button>
          {workspaceTags.map(tag => {
            const selected = normalizedActiveTag === tag.normalizedName;
            return (
              <button
                key={tag.normalizedName}
                type="button"
                aria-pressed={selected}
                onClick={() => onTagChange(selected ? undefined : tag.normalizedName)}
                className={cn(
                  'inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-kb-menu-item border-0 px-2.5 text-xs transition-[background-color,color,box-shadow] duration-(--kb-dur-fast)',
                  selected
                    ? 'bg-kb-primary font-medium text-kb-on-primary shadow-xs'
                    : 'bg-kb-surface text-kb-fg-muted shadow-kb-card hover:text-kb-fg hover:shadow-kb-surface',
                )}
              >
                <Hash size={11} aria-hidden="true" className="opacity-70" />
                <span>{tag.name}</span>
              </button>
            );
          })}
        </div>
      )}

      <section className="mt-6" aria-label="文档列表">
        {isLoading ? (
          <div role="status" aria-label="正在加载文档" aria-busy="true" className="grid gap-2">
            {[0, 1, 2, 3].map(row => (
              <div key={row} className="flex h-14 items-center gap-3 rounded-kb-card bg-kb-surface px-4 shadow-kb-card">
                <Skeleton className="size-4 shrink-0 rounded bg-kb-subtle" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className={cn('h-3.5 rounded-full', row % 2 === 0 ? 'w-2/5' : 'w-1/3')} />
                  <Skeleton className="h-2.5 w-1/4 rounded-full bg-kb-subtle" />
                </div>
                <Skeleton className="h-3 w-14 shrink-0 rounded-full bg-kb-subtle" />
              </div>
            ))}
          </div>
        ) : activeError ? (
          <div role="alert" className="rounded-kb-card bg-kb-surface p-6 text-center shadow-kb-card">
            <p className="mt-0 mb-3 text-[13px] text-kb-danger">暂时无法加载文档列表。</p>
            <Button
              type="button"
              onClick={() => {
                retryTree();
                if (normalizedActiveTag) {
                  if (workspaceTagsQuery.error) void workspaceTagsQuery.refetch();
                  if (matchedTag?.id) void tagDocsQuery.refetch();
                } else {
                  void recentDocsQuery.refetch();
                }
              }}
            >
              重试加载
            </Button>
          </div>
        ) : filteredDocs.length === 0 ? (
          <div className="rounded-kb-card bg-kb-surface px-6 py-10 text-center shadow-kb-card">
            <p className="mt-0 mb-4 text-[13.5px] text-kb-fg-muted">
              {missingTag
                ? `未找到标签“${activeTag}”，可能已被删除或暂未关联任何文档。`
                : keyword.trim() || normalizedActiveTag
                  ? '没有符合当前筛选条件的文档。'
                  : '工作区还没有文档。'}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {(keyword.trim() || normalizedActiveTag) && (
                <Button
                  type="button"
                  onClick={() => {
                    setKeyword('');
                    onTagChange(undefined);
                  }}
                >
                  清除筛选
                </Button>
              )}
              <Button variant="primary" type="button" disabled={creating} onClick={onCreate}>
                <Plus size={14} aria-hidden="true" />
                新建页面
              </Button>
            </div>
          </div>
        ) : viewMode === 'list' ? (
          <ul className="m-0 divide-y divide-kb-line/50 rounded-kb-card bg-kb-surface p-0 list-none shadow-kb-card">
            {filteredDocs.map(doc => (
              <li
                key={doc.id}
                className="group flex items-center gap-2 px-3 py-2 transition-colors duration-(--kb-dur-fast) hover:bg-kb-hover"
              >
                <button
                  type="button"
                  onMouseEnter={() => onPrefetchDocument?.(doc.id)}
                  onPointerDown={() => onPrefetchDocument?.(doc.id)}
                  onFocus={() => onPrefetchDocument?.(doc.id)}
                  onClick={() => void onOpenDocument(doc.id)}
                  className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg border-0 bg-transparent px-1.5 py-1 text-left text-kb-fg focus-visible:outline-kb-primary"
                >
                  <FileText
                    size={16}
                    aria-hidden="true"
                    className="shrink-0 text-kb-fg-muted transition-colors group-hover:text-kb-accent"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium">{doc.title}</span>
                    <span className="block truncate text-[12px] text-kb-fg-muted">{doc.path}</span>
                  </span>
                  <time
                    dateTime={doc.updatedAt}
                    className="hidden shrink-0 tabular-nums text-[12px] text-kb-fg-faint sm:inline"
                  >
                    {formatRelativeDocumentDate(doc.updatedAt, now)}
                  </time>
                </button>
                {openPeek && (
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    aria-label={`预览：${doc.title}`}
                    onClick={() => openPeek(doc.id)}
                    className="hidden shrink-0 text-kb-fg-muted opacity-75 hover:opacity-100 sm:inline-flex"
                  >
                    <Eye size={14} aria-hidden="true" />
                    预览
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <ul data-view-mode="grid" className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
            {filteredDocs.map(doc => (
              <li
                key={doc.id}
                className="group flex flex-col justify-between rounded-kb-card bg-kb-surface p-4 shadow-kb-card transition-shadow duration-(--kb-dur-fast) hover:shadow-kb-surface"
              >
                <button
                  type="button"
                  onMouseEnter={() => onPrefetchDocument?.(doc.id)}
                  onPointerDown={() => onPrefetchDocument?.(doc.id)}
                  onFocus={() => onPrefetchDocument?.(doc.id)}
                  onClick={() => void onOpenDocument(doc.id)}
                  className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-2 border-0 bg-transparent p-0 text-left text-kb-fg focus-visible:outline-kb-primary"
                >
                  <div className="flex w-full items-center gap-2">
                    <FileText
                      size={16}
                      aria-hidden="true"
                      className="shrink-0 text-kb-fg-muted group-hover:text-kb-accent"
                    />
                    <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{doc.title}</span>
                  </div>
                  <span className="line-clamp-1 text-[12px] text-kb-fg-muted">{doc.path}</span>
                </button>
                <div className="mt-4 flex items-center justify-between gap-2 border-t border-kb-line/50 pt-2.5 text-[11.5px] text-kb-fg-faint">
                  <time dateTime={doc.updatedAt} className="tabular-nums">
                    {formatRelativeDocumentDate(doc.updatedAt, now)}
                  </time>
                  {openPeek && (
                    <Button
                      variant="ghost"
                      size="sm"
                      type="button"
                      aria-label={`预览：${doc.title}`}
                      onClick={() => openPeek(doc.id)}
                      className="hidden h-7 px-2 text-xs text-kb-fg-muted hover:text-kb-fg sm:inline-flex"
                    >
                      <Eye size={13} aria-hidden="true" />
                      预览
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {!isLoading && !activeError && filteredDocs.length > 0 && isTruncated && (
          <p role="status" className="mt-3 mb-0 text-center text-[12px] text-kb-fg-muted">
            当前最多展示最近 100 篇文档；可输入关键词缩小筛选范围。
          </p>
        )}
      </section>
    </div>
  );
}
