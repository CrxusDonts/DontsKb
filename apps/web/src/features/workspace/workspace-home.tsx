import { Button, IconButton } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { ArrowRight, FileText, Inbox, PenLine, Plus, Upload } from 'lucide-react';
import { type MouseEvent, type RefObject, useMemo } from 'react';
import { queryKeys } from '../../app/query-keys';
import { useAccountId } from '../auth/account-scope';
import { type CaptureApi, type CaptureCard, useCaptureApi } from '../captures/capture-api';
import { captureKindNames } from '../captures/listing/capture-filter-model';
import { formatDocumentAncestorPath, formatRelativeDocumentDate } from '../documents/document-contract';
import { useDocumentDisplayTitle } from '../navigation/document-display-title';
import { type NavigationApi, useDocumentNavigation } from '../navigation/use-document-navigation';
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
  onOpenCapture?: ((id: string) => void) | undefined;
  onQuickCapture?: (() => void) | undefined;
  navigationApi?: NavigationApi | undefined;
  captureApi?: Pick<CaptureApi, 'list' | 'getStats'> | undefined;
}

function capturePreviewText(card: CaptureCard) {
  const title = card.displayTitle?.trim() || card.title?.trim();
  const body = card.rawText?.trim();
  if (title && body && title !== body) return `${title} — ${body}`;
  return title || body || card.sourceUrl || '未命名收集';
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
  onOpenCapture,
  onQuickCapture,
  navigationApi,
  captureApi,
}: WorkspaceHomeProps) {
  const defaultCaptureApi = useCaptureApi();
  const router = useRouter({ warn: false });
  const accountId = useAccountId();
  const workspaceId = accountId ?? items[0]?.ownerId;
  const displayTitle = useDocumentDisplayTitle();
  const navigation = useDocumentNavigation(workspaceId, true, navigationApi);
  const resolvedCaptureApi = captureApi ?? defaultCaptureApi;
  const capturesEnabled = Boolean(captureApi !== undefined || workspaceId);

  const captureStatsQuery = useQuery({
    queryKey: queryKeys.captures.stats,
    queryFn: ({ signal }) => resolvedCaptureApi.getStats(signal),
    enabled: capturesEnabled,
    staleTime: 30_000,
    retry: false,
  });

  const recentCapturesQuery = useQuery({
    queryKey: queryKeys.captures.recent(3),
    queryFn: ({ signal }) => resolvedCaptureApi.list({ view: 'all', limit: 3 }, signal),
    enabled: capturesEnabled,
    staleTime: 30_000,
    retry: false,
  });

  const itemsById = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  const recent = navigation.recent.filter(item => itemsById.has(item.documentId)).slice(0, 8);
  const recentCaptures = (recentCapturesQuery.data?.items ?? []).slice(0, 3);
  const captureTotal = captureStatsQuery.data?.total;

  const now = new Date();
  const greeting = now.getHours() < 12 ? '早上好' : now.getHours() < 18 ? '下午好' : '晚上好';
  const date = `${now.getMonth() + 1} 月 ${now.getDate()} 日 · ${now.toLocaleDateString('zh-CN', { weekday: 'long' })}`;

  const navigateWithLink = (event: MouseEvent<HTMLAnchorElement>, target: string, fallback?: () => void) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (fallback) {
      fallback();
      return;
    }
    if (router) {
      void router.navigate({ to: target as never });
    } else if (typeof window !== 'undefined') {
      window.location.assign(target);
    }
  };

  const handleQuickCapture = () => {
    if (onQuickCapture) {
      onQuickCapture();
      return;
    }
    onOpenCaptures();
    if (typeof window !== 'undefined') {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          window.dispatchEvent(new Event('dontskb:capture-compose'));
        });
      });
    }
  };

  const createButton = (
    <Button variant="primary" disabled={creating} aria-busy={creating} onClick={onCreate}>
      <Plus size={15} aria-hidden="true" />
      {creating ? '正在创建…' : '新建页面'}
    </Button>
  );

  return (
    <TooltipProvider>
      <div className="mx-auto box-border w-full max-w-[740px] px-6 pt-10 pb-14 font-kb-ui text-kb-fg md:pt-12">
        <h1 className="m-0 font-kb-serif text-[32px] leading-[1.2] font-[650] tracking-[-0.02em] text-kb-fg">
          {greeting}
        </h1>
        <p className="mt-1.5 mb-6 text-[13px] text-kb-fg-muted">{date}</p>
        <div className="flex flex-wrap items-center gap-2.5">
          {createButton}
          <Button
            variant="secondary"
            className="border-0 bg-kb-surface text-kb-fg shadow-kb-card transition-shadow hover:bg-kb-surface hover:shadow-kb-surface"
            onClick={handleQuickCapture}
          >
            <PenLine size={14} aria-hidden="true" />
            随手记
          </Button>
          <Tooltip content="导入 Markdown">
            <IconButton
              ref={importTrigger}
              label="导入 Markdown"
              variant="secondary"
              className="border-0 bg-kb-surface text-kb-fg-muted shadow-kb-card transition-shadow hover:bg-kb-surface hover:text-kb-fg hover:shadow-kb-surface"
              icon={<Upload size={15} aria-hidden="true" />}
              onClick={onImport}
            />
          </Tooltip>
        </div>
        {createError && (
          <p role="alert" className="mt-3 text-[13px] text-kb-danger">
            {createError}
          </p>
        )}

        <section className="mt-10" aria-labelledby="workspace-captures-heading">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <h2
                id="workspace-captures-heading"
                className="m-0 font-kb-serif text-[17px] font-semibold tracking-[-0.01em] text-kb-fg"
              >
                待整理收集
              </h2>
              {typeof captureTotal === 'number' && captureTotal > 0 ? (
                <span className="rounded-full bg-kb-subtle px-2 py-0.5 font-kb-mono text-[11px] font-medium tabular-nums text-kb-fg-muted">
                  {captureTotal} 条
                </span>
              ) : null}
            </div>
            <a
              href="/captures"
              onClick={event => navigateWithLink(event, '/captures', onOpenCaptures)}
              className="inline-flex items-center gap-1 rounded-kb-menu-item px-1.5 py-0.5 text-[12.5px] text-kb-fg-muted no-underline transition-colors hover:text-kb-accent focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-kb-ring"
            >
              进入收集箱
              <ArrowRight size={13} aria-hidden="true" />
            </a>
          </div>
          {recentCapturesQuery.isPending && (capturesEnabled || pending) ? (
            <div
              role="status"
              aria-label="正在加载待整理收集"
              aria-busy="true"
              className="mt-3.5 grid gap-3 sm:grid-cols-3"
            >
              {[0, 1, 2].map(row => (
                <div key={row} className="grid gap-3 rounded-kb-card bg-kb-surface p-4 shadow-kb-card">
                  <Skeleton className="h-3 w-1/3 rounded-full bg-kb-subtle" />
                  <Skeleton className="h-3.5 w-4/5 rounded-full" />
                  <Skeleton className="h-3 w-3/5 rounded-full bg-kb-subtle" />
                </div>
              ))}
            </div>
          ) : recentCapturesQuery.isError && recentCapturesQuery.data === undefined ? (
            <div role="alert" className="mt-3.5 rounded-kb-card bg-kb-surface p-4 shadow-kb-card">
              <p className="mt-0 mb-3 text-[13px] text-kb-danger">待整理收集暂时无法加载。</p>
              <Button onClick={() => void recentCapturesQuery.refetch()}>重试加载收集</Button>
            </div>
          ) : recentCaptures.length > 0 ? (
            <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {recentCaptures.map(card => (
                <a
                  key={card.id}
                  href={`/captures/${card.id}`}
                  data-capture-kind={card.kind}
                  onClick={event =>
                    navigateWithLink(
                      event,
                      `/captures/${card.id}`,
                      onOpenCapture ? () => onOpenCapture(card.id) : undefined,
                    )
                  }
                  className="group flex min-w-0 flex-col justify-between gap-2.5 rounded-kb-card border-0 bg-kb-surface p-4 text-left text-kb-fg no-underline shadow-kb-card transition-shadow duration-(--kb-dur-fast) hover:shadow-kb-surface focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-kb-ring"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-kb-fg-faint">
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
                      <span
                        aria-hidden="true"
                        className={cn(
                          'size-1.5 shrink-0 rounded-full',
                          card.kind === 'quote' ? 'bg-kb-accent' : 'bg-kb-fg-faint/60',
                        )}
                      />
                      <span className="truncate">{card.sourceHostname?.trim() || captureKindNames[card.kind]}</span>
                    </span>
                    <time dateTime={card.createdAt} className="shrink-0 font-kb-mono tabular-nums">
                      {formatRelativeDocumentDate(card.createdAt, now)}
                    </time>
                  </div>
                  <p
                    className={cn(
                      'm-0 line-clamp-3 text-[13px] leading-[1.6] text-kb-fg',
                      card.kind === 'quote' && 'font-kb-serif text-[13.5px]',
                    )}
                  >
                    {capturePreviewText(card)}
                  </p>
                  {card.tags.length > 0 ? (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {card.tags.slice(0, 2).map(tag => (
                        <span
                          key={tag.name}
                          className="truncate rounded-kb-menu-item bg-kb-subtle px-1.5 py-0.5 text-[11px] text-kb-fg-muted"
                        >
                          #{tag.name}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </a>
              ))}
            </div>
          ) : (
            <div className="mt-3.5 flex items-center justify-between gap-3 rounded-kb-card border-0 bg-kb-surface px-4 py-3.5 text-[13px] text-kb-fg-muted shadow-kb-card">
              <span className="inline-flex items-center gap-2">
                <Inbox size={15} className="text-kb-fg-faint" aria-hidden="true" />
                暂无收集卡片，可随时记录随手记或摘录。
              </span>
            </div>
          )}
        </section>

        <section className="mt-10" aria-labelledby="workspace-recent-heading">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="workspace-recent-heading"
              className="m-0 font-kb-serif text-[17px] font-semibold tracking-[-0.01em] text-kb-fg"
            >
              继续写作
            </h2>
            <a
              href="/all-docs"
              onClick={event => navigateWithLink(event, '/all-docs')}
              className="inline-flex items-center gap-1 rounded-kb-menu-item px-1.5 py-0.5 text-[12.5px] text-kb-fg-muted no-underline transition-colors hover:text-kb-accent focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-kb-ring"
            >
              全部页面
              <ArrowRight size={13} aria-hidden="true" />
            </a>
          </div>
          {pending || navigation.isLoading ? (
            <div role="status" aria-label="正在加载继续写作" aria-busy="true" className="mt-3 grid gap-2">
              {[0, 1, 2].map(row => (
                <div
                  key={row}
                  className="flex min-h-14 items-center gap-3 rounded-kb-card bg-kb-surface px-4 py-3 shadow-kb-card"
                >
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
            <div role="alert" className="mt-3 rounded-kb-card bg-kb-surface p-5 shadow-kb-card">
              <p className="mt-0 mb-3 text-[13px] text-kb-danger">工作区页面暂时无法加载。</p>
              <Button onClick={retry}>重试加载页面</Button>
            </div>
          ) : navigation.error ? (
            <div role="alert" className="mt-3 rounded-kb-card bg-kb-surface p-5 shadow-kb-card">
              <p className="mt-0 mb-3 text-[13px] text-kb-danger">最近访问暂时无法加载。</p>
              <Button onClick={navigation.retry}>重试最近访问</Button>
            </div>
          ) : recent.length === 0 ? (
            <div className="mt-3 rounded-kb-card border-0 bg-kb-surface p-6 shadow-kb-card">
              <h3 className="mt-0 text-[14px] font-medium">还没有页面</h3>
              {!creating && createButton}
            </div>
          ) : (
            <ul aria-label="继续写作" className="m-0 mt-3 grid list-none gap-2 p-0">
              {recent.map(item => (
                <li key={item.documentId}>
                  <button
                    type="button"
                    onMouseEnter={() => onPrefetchDocument?.(item.documentId)}
                    onPointerDown={() => onPrefetchDocument?.(item.documentId)}
                    onFocus={() => onPrefetchDocument?.(item.documentId)}
                    onClick={() => void onOpenDocument(item.documentId)}
                    className="group flex min-h-13 w-full cursor-pointer items-center gap-3 rounded-kb-card border-0 bg-kb-surface px-4 py-3 text-left text-kb-fg shadow-kb-card transition-shadow duration-(--kb-dur-fast) hover:shadow-kb-surface focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-kb-ring"
                  >
                    <FileText
                      size={16}
                      className="shrink-0 text-kb-fg-muted transition-colors duration-(--kb-dur-fast) group-hover:text-kb-accent"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">
                        {displayTitle(item.documentId, item.title, item.previewText ?? '', workspaceId)}
                      </span>
                      <span className="block truncate text-[12px] text-kb-fg-muted">
                        {formatDocumentAncestorPath(
                          itemsById,
                          item.documentId,
                          parent => displayTitle(parent.id, parent.title, parent.previewText ?? '', workspaceId),
                          '个人空间',
                        )}
                      </span>
                    </span>
                    <time
                      dateTime={item.updatedAt}
                      className="shrink-0 font-kb-mono text-[11.5px] tabular-nums text-kb-fg-faint"
                    >
                      {formatRelativeDocumentDate(item.updatedAt, now)}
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
    </TooltipProvider>
  );
}
