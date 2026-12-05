import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Figure } from '@dontskb/ui/kit/figure';
import { GlassPanel } from '@dontskb/ui/kit/glass-panel';
import { ListPanel } from '@dontskb/ui/kit/list-row';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import {
  ChevronRight,
  FilePlus2,
  FileText,
  Image as ImageIcon,
  Inbox,
  Lightbulb,
  Link2,
  PenLine,
  Plus,
  Quote,
  Sparkles,
  Upload,
} from 'lucide-react';
import { type MouseEvent, type RefObject, useMemo } from 'react';
import { queryKeys } from '../../app/query-keys';
import { useAccountId, useAccountUsername } from '../auth/account-scope';
import { type CaptureApi, type CaptureCard, useCaptureApi } from '../captures/capture-api';
import { captureKindNames } from '../captures/listing/capture-filter-model';
import { formatDocumentAncestorPath, formatRelativeDocumentDate } from '../documents/document-contract';
import { useDocumentDisplayTitle } from '../navigation/document-display-title';
import { type NavigationApi, useDocumentNavigation } from '../navigation/use-document-navigation';
import type { DocumentTreeItem } from './tree/document-tree';
import { WorkspaceActivity } from './workspace-activity';
import { useActivityClock } from './workspace-activity-date';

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

function CaptureKindGlyph({ kind }: { kind: CaptureCard['kind'] }) {
  const Icon =
    kind === 'link'
      ? Link2
      : kind === 'quote'
        ? Quote
        : kind === 'image'
          ? ImageIcon
          : kind === 'note'
            ? Lightbulb
            : Inbox;
  return <Icon size={18} aria-hidden="true" className="shrink-0" />;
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
  const username = useAccountUsername();
  const activityClock = useActivityClock();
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

  const heroStatement = pending
    ? '正在整理你的知识库…'
    : error
      ? '工作区页面暂时无法加载'
      : items.length === 0
        ? '准备好写下第一篇笔记'
        : recent.length > 0
          ? `近期更新 ${recent.length} 篇，随时继续落笔`
          : `知识库已收录 ${items.length} 篇文档`;

  const heroNote =
    typeof captureTotal === 'number' && captureTotal > 0
      ? `收集箱有 ${captureTotal} 条待整理`
      : recent.length > 0
        ? `上次编辑：${displayTitle(recent[0]!.documentId, recent[0]!.title, recent[0]!.previewText ?? '', workspaceId)}`
        : '安静写作、随时收集，让想法自然沉淀';

  const quickTileClass =
    'kb-glass-panel flex min-h-[76px] w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-kb-tile px-3 py-3.5 text-center font-kb-ui text-[13px] font-medium text-kb-ink no-underline outline-none transition-[transform,opacity,background-color] duration-(--kb-dur-fast) ease-(--kb-ease-out) hover:bg-kb-surface/85 active:scale-[0.97] active:opacity-70 motion-reduce:active:scale-100 motion-reduce:active:opacity-100 focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:pointer-events-none disabled:opacity-50';

  return (
    <TooltipProvider>
      <div className="mx-auto box-border grid w-full max-w-[1024px] gap-6 px-5 pt-4 pb-16 font-kb-ui text-kb-ink sm:px-6 lg:gap-7 lg:pt-7">
        <header className="grid min-w-0 gap-1">
          <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
            <h1
              className="m-0 truncate text-[16px] leading-snug font-semibold text-kb-ink-2 sm:text-[17px]"
              title={username}
            >
              {greeting}
              {username ? `，${username}` : ''}
            </h1>
            <p className="m-0 shrink-0 text-[13px] font-normal text-kb-ink-2 sm:text-[15px]">{date}</p>
          </div>
          {pending ? (
            <Skeleton aria-hidden="true" className="my-1.5 h-[72px] w-32 rounded-kb-tile sm:h-[84px]" />
          ) : !error ? (
            <Figure size="hero" value={items.length} unit="篇" className="mt-0.5" />
          ) : null}
          <p className="m-0 mt-1.5 text-[18px] leading-snug font-semibold text-kb-ink sm:text-[20px]">
            {heroStatement}
          </p>
          <p className="m-0 mt-0.5 truncate text-[14px] text-kb-ink-2 sm:text-[15px]">{heroNote}</p>
        </header>

        {createError && (
          <p role="alert" className="m-0 text-[13px] text-kb-danger">
            {createError}
          </p>
        )}

        {accountId && <WorkspaceActivity accountId={accountId} clock={activityClock} key={accountId} />}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-3.5" role="group" aria-label="快捷操作">
          <button
            type="button"
            aria-label={creating ? '正在创建…' : undefined}
            disabled={creating}
            aria-busy={creating}
            onClick={onCreate}
            className={quickTileClass}
          >
            <FilePlus2 size={22} aria-hidden="true" className="text-kb-amber" />
            <span>新建页面</span>
          </button>
          <button type="button" onClick={handleQuickCapture} className={quickTileClass}>
            <PenLine size={22} aria-hidden="true" className="text-kb-ink-2" />
            <span>随手记</span>
          </button>
          <button ref={importTrigger} type="button" onClick={onImport} className={quickTileClass}>
            <Upload size={22} aria-hidden="true" className="text-kb-ink-2" />
            <span>导入 Markdown</span>
          </button>
          <a href="/agent" onClick={event => navigateWithLink(event, '/agent')} className={quickTileClass}>
            <Sparkles size={22} aria-hidden="true" className="text-kb-ink-2" />
            <span>问 Agent</span>
          </a>
        </div>

        <div className="grid min-w-0 gap-6 lg:grid-cols-2 lg:gap-6">
          <section className="min-w-0" aria-labelledby="workspace-recent-heading">
            <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
              <h2 id="workspace-recent-heading" className="m-0 text-[15px] font-semibold text-kb-ink-2">
                继续写作
              </h2>
              <a
                href="/all-docs"
                onClick={event => navigateWithLink(event, '/all-docs')}
                className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[13px] font-medium text-kb-ink-2 no-underline transition-colors hover:text-kb-ink focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-kb-ring"
              >
                全部页面
                <ChevronRight size={14} aria-hidden="true" className="text-kb-ink-3" />
              </a>
            </div>
            {pending || navigation.isLoading ? (
              <ListPanel role="status" aria-label="正在加载继续写作" aria-busy="true">
                {[0, 1, 2].map(row => (
                  <div
                    key={row}
                    className="relative flex min-h-[66px] items-center gap-3 px-[18px] py-2.5 after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-[60px] after:h-[0.5px] after:bg-kb-hairline after:content-[''] last:after:hidden"
                  >
                    <Skeleton className="size-5 shrink-0 rounded-full bg-kb-well" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <Skeleton className={cn('h-3.5 rounded-full', row % 2 === 0 ? 'w-3/5' : 'w-2/5')} />
                      <Skeleton className="h-2.5 w-1/4 rounded-full bg-kb-well" />
                    </div>
                    <Skeleton className="h-3 w-12 shrink-0 rounded-full bg-kb-well" />
                  </div>
                ))}
              </ListPanel>
            ) : error ? (
              <GlassPanel role="alert" radius="panel" className="p-5">
                <p className="mt-0 mb-3 text-[14px] text-kb-danger">工作区页面暂时无法加载。</p>
                <Button variant="secondary" onClick={retry}>
                  重试加载页面
                </Button>
              </GlassPanel>
            ) : navigation.error ? (
              <GlassPanel role="alert" radius="panel" className="p-5">
                <p className="mt-0 mb-3 text-[14px] text-kb-danger">最近访问暂时无法加载。</p>
                <Button variant="secondary" onClick={navigation.retry}>
                  重试最近访问
                </Button>
              </GlassPanel>
            ) : recent.length === 0 ? (
              <GlassPanel radius="panel" className="p-5">
                {items.length > 0 ? (
                  <p className="m-0 text-[14px] text-kb-ink-2">还没有最近访问的页面</p>
                ) : (
                  <>
                    <h3 className="mt-0 mb-3 text-[15px] font-semibold text-kb-ink">还没有页面</h3>
                    {!creating && (
                      <Button variant="primary" disabled={creating} aria-busy={creating} onClick={onCreate}>
                        <Plus size={15} aria-hidden="true" />
                        新建页面
                      </Button>
                    )}
                  </>
                )}
              </GlassPanel>
            ) : (
              <ListPanel>
                <ul aria-label="继续写作" className="m-0 grid list-none grid-cols-1 p-0">
                  {recent.map((item, index) => {
                    const isLatest = index === 0;
                    return (
                      <li
                        key={item.documentId}
                        className="relative after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-[60px] after:h-[0.5px] after:bg-kb-hairline after:content-[''] last:after:hidden"
                      >
                        <button
                          type="button"
                          onMouseEnter={() => onPrefetchDocument?.(item.documentId)}
                          onPointerDown={() => onPrefetchDocument?.(item.documentId)}
                          onFocus={() => onPrefetchDocument?.(item.documentId)}
                          onClick={() => void onOpenDocument(item.documentId)}
                          className="group flex min-h-[66px] w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-[18px] py-2.5 text-left text-kb-ink transition-[background-color,opacity] duration-(--kb-dur-fast) hover:bg-kb-hover active:opacity-70 focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-kb-ring"
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              'flex w-[30px] shrink-0 items-center justify-center',
                              isLatest ? 'text-kb-amber' : 'text-kb-ink-2',
                            )}
                          >
                            <FileText size={18} aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span
                              className={cn(
                                'block truncate text-[15px] leading-snug text-kb-ink sm:text-[16px]',
                                isLatest ? 'font-semibold' : 'font-normal',
                              )}
                            >
                              {displayTitle(item.documentId, item.title, item.previewText ?? '', workspaceId)}
                            </span>
                            <span
                              className={cn(
                                'mt-0.5 block truncate text-[13px] leading-snug sm:text-[14px]',
                                isLatest ? 'text-kb-amber' : 'text-kb-ink-2',
                              )}
                            >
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
                            className={cn(
                              'kb-tabular shrink-0 text-[13px] sm:text-[14px]',
                              isLatest ? 'font-semibold text-kb-ink' : 'font-normal text-kb-ink-2',
                            )}
                          >
                            {formatRelativeDocumentDate(item.updatedAt, now)}
                          </time>
                          <ChevronRight
                            size={14}
                            strokeWidth={2.25}
                            aria-hidden="true"
                            className="shrink-0 text-kb-ink-3"
                          />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </ListPanel>
            )}
          </section>

          <section className="min-w-0" aria-labelledby="workspace-captures-heading">
            <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
              <div className="flex items-baseline gap-2">
                <h2 id="workspace-captures-heading" className="m-0 text-[15px] font-semibold text-kb-ink-2">
                  待整理收集
                </h2>
                {typeof captureTotal === 'number' && captureTotal > 0 ? (
                  <span className="kb-tabular text-[13px] font-medium text-kb-ink-2">{captureTotal} 条</span>
                ) : null}
              </div>
              <a
                href="/captures"
                onClick={event => navigateWithLink(event, '/captures', onOpenCaptures)}
                className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[13px] font-medium text-kb-ink-2 no-underline transition-colors hover:text-kb-ink focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-kb-ring"
              >
                进入收集箱
                <ChevronRight size={14} aria-hidden="true" className="text-kb-ink-3" />
              </a>
            </div>
            {recentCapturesQuery.isPending && (capturesEnabled || pending) ? (
              <ListPanel role="status" aria-label="正在加载待整理收集" aria-busy="true">
                {[0, 1, 2].map(row => (
                  <div
                    key={row}
                    className="relative flex min-h-[66px] items-center gap-3 px-[18px] py-2.5 after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-[60px] after:h-[0.5px] after:bg-kb-hairline after:content-[''] last:after:hidden"
                  >
                    <Skeleton className="size-5 shrink-0 rounded-full bg-kb-well" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <Skeleton className="h-3.5 w-4/5 rounded-full" />
                      <Skeleton className="h-2.5 w-1/3 rounded-full bg-kb-well" />
                    </div>
                  </div>
                ))}
              </ListPanel>
            ) : recentCapturesQuery.isError && recentCapturesQuery.data === undefined ? (
              <GlassPanel role="alert" radius="panel" className="p-5">
                <p className="mt-0 mb-3 text-[14px] text-kb-danger">待整理收集暂时无法加载。</p>
                <Button variant="secondary" onClick={() => void recentCapturesQuery.refetch()}>
                  重试加载收集
                </Button>
              </GlassPanel>
            ) : recentCaptures.length > 0 ? (
              <ListPanel>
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
                    className="group relative flex min-h-[66px] min-w-0 items-center gap-3 bg-transparent px-[18px] py-2.5 text-left text-kb-ink no-underline transition-[background-color,opacity] duration-(--kb-dur-fast) hover:bg-kb-hover active:opacity-70 focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-kb-ring after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-[60px] after:h-[0.5px] after:bg-kb-hairline after:content-[''] last:after:hidden"
                  >
                    <span
                      aria-hidden="true"
                      className="flex w-[30px] shrink-0 items-center justify-center text-kb-ink-2"
                    >
                      <CaptureKindGlyph kind={card.kind} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="m-0 truncate text-[15px] leading-snug font-normal text-kb-ink sm:text-[16px]">
                        {capturePreviewText(card)}
                      </p>
                      <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-kb-ink-2">
                        <span
                          aria-hidden="true"
                          className={cn(
                            'size-1.5 shrink-0 rounded-full',
                            card.kind === 'quote' ? 'bg-kb-accent' : 'bg-kb-ink-3',
                          )}
                        />
                        <span className="truncate">{card.sourceHostname?.trim() || captureKindNames[card.kind]}</span>
                        {card.tags.slice(0, 2).map(tag => (
                          <span key={tag.name} className="truncate rounded-full bg-kb-well px-2 py-0.5 text-[11px]">
                            #{tag.name}
                          </span>
                        ))}
                      </div>
                    </div>
                    <time
                      dateTime={card.createdAt}
                      className="kb-tabular shrink-0 text-[13px] text-kb-ink-2 sm:text-[14px]"
                    >
                      {formatRelativeDocumentDate(card.createdAt, now)}
                    </time>
                    <ChevronRight aria-hidden="true" size={14} strokeWidth={2.25} className="shrink-0 text-kb-ink-3" />
                  </a>
                ))}
              </ListPanel>
            ) : (
              <GlassPanel radius="panel" className="flex items-center gap-3 px-[18px] py-4 text-[14px] text-kb-ink-2">
                <Inbox size={18} className="shrink-0 text-kb-ink-3" aria-hidden="true" />
                <span>暂无收集卡片，可随时记录随手记或摘录。</span>
              </GlassPanel>
            )}
          </section>
        </div>
      </div>
    </TooltipProvider>
  );
}
