import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { Popover, PopoverContent, PopoverTrigger } from '@dontskb/ui/kit/popover';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Eye, FileText, Inbox, ListFilter, Terminal } from 'lucide-react';
import { PagePicker } from '../../ui/page-picker';
import { type DocumentSnapshot, formatShortDateTime } from '../documents/document-contract';
import type { DocumentTag } from '../documents/tags/use-document-tags';
import { SearchSnippet } from '../search/search-snippet';
import type { SearchResult, SearchScope } from '../search/use-document-search';
import type { PaletteCommand } from './command-palette';

export function startOfUpdatedRange(days: number): string {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - days + 1);
  return date.toISOString();
}

interface PaletteTreeOption {
  id: string;
  path: string;
}

export function CommandPaletteFilterBar({
  scope,
  onScopeChange,
  filtersOpen,
  onFiltersOpenChange,
  activeFilterCount,
  tag,
  onTagChange,
  tagOptions,
  rootDocumentId,
  onRootDocumentIdChange,
  treeOptions,
  updatedRange,
  onUpdatedRangeChange,
  onClearFilters,
}: {
  scope: SearchScope;
  onScopeChange: (scope: SearchScope) => void;
  filtersOpen: boolean;
  onFiltersOpenChange: (open: boolean) => void;
  activeFilterCount: number;
  tag: string;
  onTagChange: (tag: string) => void;
  tagOptions: readonly DocumentTag[];
  rootDocumentId: string;
  onRootDocumentIdChange: (id: string) => void;
  treeOptions: readonly PaletteTreeOption[];
  updatedRange: string;
  onUpdatedRangeChange: (value: string) => void;
  onClearFilters: () => void;
}) {
  return (
    <div
      className="flex shrink-0 items-center justify-between gap-2 border-b-[0.5px] border-kb-hairline px-3.5 py-2"
      onMouseDown={event => {
        if (
          event.button === 0 &&
          event.target instanceof Element &&
          event.target.closest('[data-slot="segmented-item"]') &&
          document.activeElement?.matches('[data-slot="command-input"]')
        )
          event.preventDefault();
      }}
    >
      <Segmented
        size="sm"
        aria-label="搜索范围"
        value={scope}
        options={[
          { value: 'all', label: '全部' },
          { value: 'documents', label: '页面' },
          { value: 'captures', label: '卡片' },
        ]}
        onValueChange={onScopeChange}
      />
      <Popover open={filtersOpen} onOpenChange={onFiltersOpenChange}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="sm">
            <ListFilter size={14} aria-hidden="true" />
            筛选{activeFilterCount > 0 && <Badge>{activeFilterCount}</Badge>}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="grid gap-3 p-3" onKeyDown={event => event.stopPropagation()}>
          {scope !== 'captures' && (
            <>
              <label className="grid gap-1">
                页面标签
                <Select
                  value={tag ? `tag:${tag}` : 'all-tags'}
                  onValueChange={value => onTagChange(value === 'all-tags' ? '' : value.slice(4))}
                >
                  <SelectTrigger aria-label="筛选标签">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all-tags">全部标签</SelectItem>
                    {tag && !tagOptions.some(item => item.normalizedName === tag) && (
                      <SelectItem value={`tag:${tag}`}>所选标签已不可用（{tag}）</SelectItem>
                    )}
                    {tagOptions.map(item => (
                      <SelectItem key={item.normalizedName} value={`tag:${item.normalizedName}`}>
                        {item.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="grid gap-1">
                页面范围
                <PagePicker aria-label="筛选页面子树" value={rootDocumentId} onValueChange={onRootDocumentIdChange}>
                  <option value="">整个知识库</option>
                  {rootDocumentId && !treeOptions.some(item => item.id === rootDocumentId) && (
                    <option value={rootDocumentId}>所选页面已不可用</option>
                  )}
                  {treeOptions.map(item => (
                    <option key={item.id} value={item.id}>
                      {item.path}
                      （含子页面）
                    </option>
                  ))}
                </PagePicker>
              </label>
            </>
          )}
          <label className="grid gap-1">
            更新时间
            <Select value={updatedRange} onValueChange={onUpdatedRangeChange}>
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
            <Button variant="ghost" size="sm" onClick={onClearFilters}>
              清除筛选
            </Button>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

export function CommandPalettePreview({
  query,
  activeCommand,
  activeResult,
  pathsByDocumentId,
  workspaceId,
  displayTitle,
  previewSnapshot,
  previewText,
  previewCharCount,
  onPeekDocument,
}: {
  query: string;
  activeCommand: PaletteCommand | null;
  activeResult: SearchResult | null;
  pathsByDocumentId: ReadonlyMap<string, string>;
  workspaceId?: string | undefined;
  displayTitle: (id: string, title: string, fallback: string, workspaceId?: string) => string;
  previewSnapshot?: DocumentSnapshot | undefined;
  previewText?: string | undefined;
  previewCharCount?: number | undefined;
  onPeekDocument?: ((documentId: string, blockId?: string) => void) | undefined;
}) {
  return (
    <aside
      data-command-preview
      aria-label="结果预览"
      className="hidden w-[240px] shrink-0 flex-col gap-2.5 overflow-y-auto border-l-[0.5px] border-kb-hairline bg-kb-well/35 p-4 text-[12.5px] text-kb-ink sm:flex"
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
            {formatShortDateTime(previewSnapshot?.updatedAt ?? activeResult.updatedAt) && (
              <span>更新于 {formatShortDateTime(previewSnapshot?.updatedAt ?? activeResult.updatedAt)}</span>
            )}
          </div>
          <p className="m-0 line-clamp-8 flex-1 whitespace-pre-wrap leading-relaxed text-kb-fg-muted">
            {activeResult.sourceBlockId && activeResult.snippet ? (
              <SearchSnippet text={activeResult.snippet} query={query} />
            ) : previewText !== undefined ? (
              previewText || '此页面暂无内容'
            ) : (
              activeResult.snippet || '选中后按 Enter 打开完整页面'
            )}
          </p>
          {onPeekDocument && (
            <div className="pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-kb-primary"
                onClick={() => onPeekDocument(activeResult.documentId, activeResult.sourceBlockId ?? undefined)}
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
          {formatShortDateTime(activeResult.updatedAt) && (
            <span className="text-[11px] tabular-nums text-kb-fg-faint">
              更新于 {formatShortDateTime(activeResult.updatedAt)}
            </span>
          )}
          <p className="m-0 line-clamp-8 whitespace-pre-wrap leading-relaxed text-kb-fg-muted">
            {activeResult.snippet ? (
              <SearchSnippet text={activeResult.snippet} query={query} />
            ) : (
              activeResult.sourceUrl || '打开查看完整收集内容'
            )}
          </p>
        </div>
      ) : (
        <div className="flex flex-1 flex-col justify-center text-center text-[12px] text-kb-fg-faint">
          <p className="m-0">选择页面、卡片或命令以查看摘要预览</p>
        </div>
      )}
    </aside>
  );
}
