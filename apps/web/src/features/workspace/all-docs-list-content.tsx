import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { GlassPanel } from '@dontskb/ui/kit/glass-panel';
import { ListPanel } from '@dontskb/ui/kit/list-row';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { ChevronRight, Eye, FileText, Plus } from 'lucide-react';
import { formatRelativeDocumentDate } from '../documents/document-contract';

export interface AllDocsRowItem {
  id: string;
  title: string;
  rawTitle: string;
  path: string;
  updatedAt?: string | undefined;
  revision?: number | undefined;
}

export function AllDocsListContent({
  displayedDocs,
  viewMode,
  isLoading,
  isUpdatingList,
  activeError,
  missingTag,
  activeTag,
  normalizedActiveTag,
  keyword,
  creating,
  isTruncated,
  now,
  onRetry,
  onClearFilters,
  onCreate,
  onOpenDocument,
  onPrefetchDocument,
  openPeek,
}: {
  displayedDocs: readonly AllDocsRowItem[];
  viewMode: 'list' | 'grid';
  isLoading: boolean;
  isUpdatingList: boolean;
  activeError: unknown;
  missingTag: boolean;
  activeTag?: string | undefined;
  normalizedActiveTag?: string | undefined;
  keyword: string;
  creating: boolean;
  isTruncated: boolean;
  now: Date;
  onRetry: () => void;
  onClearFilters: () => void;
  onCreate: () => void;
  onOpenDocument: (documentId: string) => void | Promise<void>;
  onPrefetchDocument?: ((documentId: string) => void) | undefined;
  openPeek?: ((documentId: string) => void) | undefined;
}) {
  return (
    <section className="mt-6" aria-label="文档列表">
      {isLoading ? (
        <ListPanel role="status" aria-label="正在加载文档" aria-busy="true">
          {[0, 1, 2, 3].map(row => (
            <div
              key={row}
              className="relative flex min-h-[62px] items-center gap-3 px-[18px] py-2.5 after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-[60px] after:h-[0.5px] after:bg-kb-hairline after:content-[''] last:after:hidden"
            >
              <Skeleton className="size-5 shrink-0 rounded-full bg-kb-well" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className={cn('h-3.5 rounded-full', row % 2 === 0 ? 'w-2/5' : 'w-1/3')} />
                <Skeleton className="h-2.5 w-1/4 rounded-full bg-kb-well" />
              </div>
              <Skeleton className="h-3 w-14 shrink-0 rounded-full bg-kb-well" />
            </div>
          ))}
        </ListPanel>
      ) : activeError ? (
        <GlassPanel role="alert" radius="panel" className="p-6 text-center">
          <p className="mt-0 mb-3 text-[14px] text-kb-danger">暂时无法加载文档列表。</p>
          <Button type="button" variant="secondary" onClick={onRetry}>
            重试加载
          </Button>
        </GlassPanel>
      ) : displayedDocs.length === 0 ? (
        <GlassPanel radius="panel" className="px-6 py-10 text-center">
          <p className="mt-0 mb-4 text-[14px] text-kb-ink-2">
            {missingTag
              ? `未找到标签“${activeTag}”，可能已被删除或暂未关联任何文档。`
              : keyword.trim() || normalizedActiveTag
                ? '没有符合当前筛选条件的文档。'
                : '工作区还没有文档。'}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {(keyword.trim() || normalizedActiveTag) && (
              <Button type="button" variant="secondary" onClick={onClearFilters}>
                清除筛选
              </Button>
            )}
            <Button variant="primary" type="button" disabled={creating} onClick={onCreate}>
              <Plus size={14} aria-hidden="true" />
              新建页面
            </Button>
          </div>
        </GlassPanel>
      ) : viewMode === 'list' ? (
        <ListPanel className={cn('transition-opacity', isUpdatingList && 'opacity-65')}>
          <ul className="m-0 list-none p-0">
            {displayedDocs.map(doc => (
              <li
                key={doc.id}
                className="group relative flex min-h-[62px] items-center gap-2 px-3 py-1.5 transition-colors duration-(--kb-dur-fast) hover:bg-kb-hover after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-[60px] after:h-[0.5px] after:bg-kb-hairline after:content-[''] last:after:hidden"
              >
                <button
                  type="button"
                  onMouseEnter={() => onPrefetchDocument?.(doc.id)}
                  onPointerDown={() => onPrefetchDocument?.(doc.id)}
                  onFocus={() => onPrefetchDocument?.(doc.id)}
                  onClick={() => void onOpenDocument(doc.id)}
                  className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-kb-ribbon border-0 bg-transparent px-1.5 py-1 text-left text-kb-ink focus-visible:outline-kb-amber"
                >
                  <span aria-hidden="true" className="flex w-[30px] shrink-0 items-center justify-center text-kb-ink-2">
                    <FileText size={18} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-normal text-kb-ink sm:text-[16px]">
                      {doc.title}
                    </span>
                    <span className="mt-0.5 block truncate text-[13px] text-kb-ink-2">{doc.path}</span>
                  </span>
                  <time
                    dateTime={doc.updatedAt}
                    className="kb-tabular hidden shrink-0 text-[13px] text-kb-ink-2 sm:inline"
                  >
                    {formatRelativeDocumentDate(doc.updatedAt, now)}
                  </time>
                  <ChevronRight
                    size={14}
                    strokeWidth={2.25}
                    aria-hidden="true"
                    className="hidden shrink-0 text-kb-ink-3 sm:inline"
                  />
                </button>
                {openPeek && (
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    aria-label={`预览：${doc.title}`}
                    onClick={() => openPeek(doc.id)}
                    className="hidden shrink-0 text-kb-ink-2 opacity-80 hover:text-kb-ink hover:opacity-100 sm:inline-flex"
                  >
                    <Eye size={14} aria-hidden="true" />
                    预览
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </ListPanel>
      ) : (
        <ul
          data-view-mode="grid"
          className={cn(
            'm-0 grid list-none grid-cols-1 gap-3.5 p-0 transition-opacity sm:grid-cols-2 lg:grid-cols-3',
            isUpdatingList && 'opacity-65',
          )}
        >
          {displayedDocs.map(doc => (
            <li
              key={doc.id}
              className="kb-glass-panel group flex flex-col justify-between rounded-kb-tile p-[18px] transition-[background-color,transform] duration-(--kb-dur-fast) hover:bg-kb-surface/85"
            >
              <button
                type="button"
                onMouseEnter={() => onPrefetchDocument?.(doc.id)}
                onPointerDown={() => onPrefetchDocument?.(doc.id)}
                onFocus={() => onPrefetchDocument?.(doc.id)}
                onClick={() => void onOpenDocument(doc.id)}
                className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-2 border-0 bg-transparent p-0 text-left text-kb-ink focus-visible:outline-kb-amber"
              >
                <div className="flex w-full items-center gap-2.5">
                  <FileText size={18} aria-hidden="true" className="shrink-0 text-kb-ink-2" />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-kb-ink">{doc.title}</span>
                </div>
                <span className="line-clamp-1 text-[13px] text-kb-ink-2">{doc.path}</span>
              </button>
              <div className="mt-4 flex items-center justify-between gap-2 border-t-[0.5px] border-kb-hairline pt-2.5 text-[12px] text-kb-ink-2">
                <time dateTime={doc.updatedAt} className="kb-tabular">
                  {formatRelativeDocumentDate(doc.updatedAt, now)}
                </time>
                {openPeek && (
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    aria-label={`预览：${doc.title}`}
                    onClick={() => openPeek(doc.id)}
                    className="hidden h-7 px-2.5 text-xs text-kb-ink-2 hover:text-kb-ink sm:inline-flex"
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
      {!isLoading && !activeError && displayedDocs.length > 0 && isTruncated && (
        <p role="status" className="mt-3 mb-0 text-center text-[12px] text-kb-ink-2">
          当前最多展示最近 100 篇文档；可输入关键词缩小筛选范围。
        </p>
      )}
    </section>
  );
}
