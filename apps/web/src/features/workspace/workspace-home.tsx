import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { ArrowRight, FileText, Plus, Upload } from 'lucide-react';
import type { RefObject } from 'react';
import { useAccountId } from '../auth/account-scope';
import { type CaptureApi, useCaptureApi } from '../captures/capture-api';
import { useDocumentDisplayTitle } from '../navigation/document-display-title';
import { type NavigationApi, useDocumentNavigation } from '../navigation/use-document-navigation';
import { useCaptureInboxCount } from '../shell/use-capture-inbox-count';
import { documentAncestors } from './navigation/document-breadcrumbs';
import type { DocumentTreeItem } from './tree/document-tree';

interface WorkspaceHomeProps {
  items: readonly DocumentTreeItem[];
  pending: boolean;
  error: Error | null;
  retry: () => void;
  creating: boolean;
  createError?: string | null | undefined;
  onCreate: () => void;
  onImport: () => void;
  importTrigger: RefObject<HTMLButtonElement | null>;
  onOpenDocument: (id: string) => void | Promise<void>;
  onPrefetchDocument?: ((id: string) => void) | undefined;
  onOpenCaptures: () => void;
  navigationApi?: NavigationApi | undefined;
  captureApi?: CaptureApi | undefined;
}

function relativeUpdate(value: string, now: Date) {
  const date = new Date(value);
  const minutes = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 60_000));
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) {
    if (minutes < 1) return '刚刚';
    if (minutes < 60) return `${minutes} 分钟前`;
    return `${Math.floor(minutes / 60)} 小时前`;
  }
  if (date.toDateString() === yesterday.toDateString()) return '昨天';
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

export function WorkspaceHome({
  items,
  pending,
  error,
  retry,
  creating,
  createError,
  onCreate,
  onImport,
  importTrigger,
  onOpenDocument,
  onPrefetchDocument,
  onOpenCaptures,
  navigationApi,
  captureApi,
}: WorkspaceHomeProps) {
  const accountId = useAccountId();
  const workspaceId = accountId ?? items[0]?.ownerId ?? items[0]?.workspaceId;
  const displayTitle = useDocumentDisplayTitle();
  const navigation = useDocumentNavigation(workspaceId, true, navigationApi);
  const inboxCount = useCaptureInboxCount(useCaptureApi(captureApi));
  const activeIds = new Set(items.map(item => item.id));
  const recent = navigation.recent.filter(item => activeIds.has(item.documentId)).slice(0, 8);
  const now = new Date();
  const greeting = now.getHours() < 12 ? '早上好' : now.getHours() < 18 ? '下午好' : '晚上好';
  const date = `${now.getMonth() + 1} 月 ${now.getDate()} 日 ${now.toLocaleDateString('zh-CN', { weekday: 'long' })}`;
  const createButton = (
    <Button variant="primary" disabled={creating} aria-busy={creating} onClick={onCreate}>
      <Plus aria-hidden="true" />
      {creating ? '正在创建…' : '新建页面'}
    </Button>
  );
  return (
    <div className="mx-auto box-border w-full max-w-[720px] px-6 pt-12 pb-10 font-kb-ui text-kb-fg">
      <h1 className="m-0 text-[28px] font-[650]">{greeting}</h1>
      <p className="mt-2 mb-6 text-[13px] text-kb-fg-muted">{date}</p>
      <div className="flex flex-wrap gap-2">
        {createButton}
        <Button ref={importTrigger} onClick={onImport}>
          <Upload aria-hidden="true" />
          导入 Markdown
        </Button>
      </div>
      {createError && (
        <p role="alert" className="text-[13px] text-kb-danger">
          {createError}
        </p>
      )}
      {inboxCount !== undefined && inboxCount > 0 && (
        <div className="mt-6 flex items-center justify-between gap-2 rounded-kb-card border border-solid border-kb-line bg-kb-subtle/50 p-4 transition-colors duration-(--kb-dur-fast) hover:border-kb-primary/25 hover:bg-kb-tint/45">
          <span className="text-[13.5px]">收集箱里有 {inboxCount} 条待整理</span>
          <Button asChild variant="ghost" className="text-kb-primary">
            <a
              href="/captures"
              onClick={event => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                onOpenCaptures();
              }}
            >
              去整理
            </a>
          </Button>
        </div>
      )}
      <section className="mt-8" aria-labelledby="workspace-recent-heading">
        <h2 id="workspace-recent-heading" className="mb-3 text-[18px] font-semibold">
          继续写
        </h2>
        {pending || navigation.isLoading ? (
          <div role="status" aria-label="正在加载继续写" aria-busy="true" className="grid gap-1">
            {[0, 1, 2].map(row => (
              <div key={row} className="flex min-h-14 items-center gap-3 px-2 py-3">
                <Skeleton className="size-[18px] shrink-0 rounded bg-kb-subtle" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className={cn('h-3.5 rounded-full', row % 2 === 0 ? 'w-3/5' : 'w-2/5')} />
                  <Skeleton className="h-2.5 w-1/4 rounded-full bg-kb-subtle" />
                </div>
                <Skeleton className="h-3 w-12 shrink-0 rounded-full bg-kb-subtle" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div role="alert">
            <p>工作区页面暂时无法加载。</p>
            <Button onClick={retry}>重试加载页面</Button>
          </div>
        ) : navigation.error ? (
          <div role="alert">
            <p>最近访问暂时无法加载。</p>
            <Button onClick={navigation.retry}>重试最近访问</Button>
          </div>
        ) : recent.length === 0 ? (
          <div className="rounded-kb-card bg-kb-subtle p-6">
            <h3 className="mt-0 text-[14px] font-medium">还没有页面</h3>
            {!creating && createButton}
          </div>
        ) : (
          <ul aria-label="继续写" className="m-0 list-none p-0">
            {recent.map(item => (
              <li key={item.documentId}>
                <button
                  type="button"
                  onMouseEnter={() => onPrefetchDocument?.(item.documentId)}
                  onPointerDown={() => onPrefetchDocument?.(item.documentId)}
                  onFocus={() => onPrefetchDocument?.(item.documentId)}
                  onClick={() => void onOpenDocument(item.documentId)}
                  className="group flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-kb-control border-0 bg-transparent px-2.5 py-3 text-left text-kb-fg transition-colors duration-(--kb-dur-fast) hover:bg-kb-subtle focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-kb-ring"
                >
                  <FileText
                    size={18}
                    className="shrink-0 text-kb-fg-muted transition-colors duration-(--kb-dur-fast) group-hover:text-kb-primary"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium">
                      {displayTitle(item.documentId, item.title, item.previewText ?? '', workspaceId)}
                    </span>
                    <span className="block truncate text-[12px] text-kb-fg-muted">
                      {documentAncestors(items, item.documentId)
                        .map(parent => displayTitle(parent.id, parent.title, parent.previewText ?? '', workspaceId))
                        .join(' / ') || '个人空间'}
                    </span>
                  </span>
                  <time dateTime={item.updatedAt} className="shrink-0 tabular-nums text-[12px] text-kb-fg-muted">
                    {relativeUpdate(item.updatedAt, now)}
                  </time>
                  <ArrowRight
                    size={14}
                    aria-hidden="true"
                    className="shrink-0 text-kb-fg-faint opacity-0 transition-[opacity,transform] duration-150 ease-(--kb-ease-out) group-hover:translate-x-0.5 group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
                  />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
