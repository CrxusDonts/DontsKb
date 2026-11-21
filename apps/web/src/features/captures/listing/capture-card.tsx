import { IconButton } from '@dontskb/ui/kit/button';
import { Checkbox } from '@dontskb/ui/kit/checkbox';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { useRouter } from '@tanstack/react-router';
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight as ArrowUpRightIcon,
  FileText,
  Image as ImageIcon,
  Link2,
  Link as LinkIcon,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { type MouseEvent, memo, useId, useLayoutEffect, useRef } from 'react';
import { useProtectedImage } from '../../assets/asset-content';
import type { Capture, CaptureFilters } from '../capture-api';
import { captureCardCopy, captureSourceLabels } from './capture-copy';

export interface CaptureQuickActions {
  disabled?: boolean;
  onArchive?: ((capture: Capture) => void) | undefined;
  onRestore?: ((capture: Capture) => void) | undefined;
  onLink?: ((capture: Capture) => void) | undefined;
  onTrash?: ((capture: Capture) => void) | undefined;
}

export function activeCaptureDocumentCount(capture: Capture): number | undefined {
  return (
    capture.organization?.linkedDocumentCount ?? capture.documentLinks?.filter(link => link.status === 'active').length
  );
}

export function CaptureImage({
  assetId,
  alt = '',
  className = 'h-full w-full object-cover',
}: {
  assetId: string;
  alt?: string;
  className?: string;
}) {
  const image = useProtectedImage(assetId);
  return image.url ? (
    <img
      className={className}
      src={image.url}
      alt={alt}
      width={84}
      height={84}
      loading="lazy"
      decoding="async"
      crossOrigin="anonymous"
      referrerPolicy="no-referrer"
      onError={() => image.onError(image.version)}
    />
  ) : (
    <ImageIcon size={22} aria-hidden="true" className="text-kb-fg-faint" />
  );
}

function hostMonogram(hostname: string | null): string | null {
  if (!hostname) return null;
  const clean = hostname.replace(/^www\./i, '');
  const char = clean.match(/[a-zA-Z0-9\p{Script=Han}]/u)?.[0];
  return char ? char.toUpperCase() : null;
}

const EMPTY_FILTERS: CaptureFilters = {};

export interface CaptureCardProps {
  capture: Capture;
  current?: boolean;
  selection?:
    | {
        checked: boolean;
        anyChecked: boolean;
        disabled: boolean;
        limitReached?: boolean;
        onToggle: (id: string) => void;
      }
    | undefined;
  filters?: CaptureFilters;
  onOpen?: (id: string) => void;
  onInspect?: ((capture: Capture) => void) | undefined;
  onTagClick?: ((tag: string) => void) | undefined;
  quickActions?: CaptureQuickActions | undefined;
}

function areCaptureCardPropsEqual(prev: CaptureCardProps, next: CaptureCardProps): boolean {
  if (
    prev.capture !== next.capture ||
    prev.current !== next.current ||
    prev.filters !== next.filters ||
    prev.onOpen !== next.onOpen ||
    prev.onInspect !== next.onInspect ||
    prev.onTagClick !== next.onTagClick ||
    prev.quickActions !== next.quickActions
  ) {
    return false;
  }
  if (prev.selection === next.selection) return true;
  if (!prev.selection || !next.selection) return false;
  return (
    prev.selection.checked === next.selection.checked &&
    prev.selection.anyChecked === next.selection.anyChecked &&
    prev.selection.disabled === next.selection.disabled &&
    prev.selection.limitReached === next.selection.limitReached &&
    prev.selection.onToggle === next.selection.onToggle
  );
}

export const CaptureCard = memo(function CaptureCard({
  capture,
  filters = EMPTY_FILTERS,
  onOpen,
  onInspect,
  onTagClick,
  quickActions,
  current = false,
  selection,
}: CaptureCardProps) {
  const limitId = useId();
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value !== undefined) search.set(key, String(value));
  const href = `/captures/${capture.id}${search.size ? `?${search}` : ''}`;
  const router = useRouter({ warn: false });
  const previewRef = useRef<HTMLDivElement>(null);
  const previousPreview = useRef({ id: capture.id, status: capture.previewStatus });
  useLayoutEffect(() => {
    const previous = previousPreview.current;
    previousPreview.current = { id: capture.id, status: capture.previewStatus };
    const preview = previewRef.current;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (
      previous.id !== capture.id ||
      previous.status !== 'pending' ||
      capture.previewStatus !== 'ready' ||
      reducedMotion?.matches ||
      !preview?.animate
    )
      return;
    const style = getComputedStyle(preview);
    const durationToken = style.getPropertyValue('--motion-enter').trim();
    const duration = parseFloat(durationToken) * (durationToken.endsWith('ms') ? 1 : 1000);
    const animation = preview.animate([{ opacity: 0.55 }, { opacity: 1 }], {
      duration: Number.isFinite(duration) ? duration : 180,
      easing: style.getPropertyValue('--motion-ease-out').trim() || 'ease-out',
    });
    const stopForReducedMotion = () => {
      if (reducedMotion?.matches) animation.cancel();
    };
    reducedMotion?.addEventListener('change', stopForReducedMotion);
    return () => {
      animation.cancel();
      reducedMotion?.removeEventListener('change', stopForReducedMotion);
    };
  }, [capture.id, capture.previewStatus]);

  let hostname: string | null = null;
  try {
    hostname = capture.sourceUrl ? new URL(capture.sourceUrl).hostname : null;
  } catch {
    hostname = null;
  }

  const imageAssets = capture.kind === 'image' ? capture.assetIds : capture.assetIds.slice(0, 3);
  const hasMedia = Boolean(capture.previewImageAssetId || imageAssets.length > 0);
  const copy = captureCardCopy(capture);
  const activeLinkCount = activeCaptureDocumentCount(capture) ?? 0;
  const firstActiveLink = capture.documentLinks?.find(link => link.status === 'active');
  const tags = capture.tags ?? [];
  const visibleTags = tags.slice(0, 3);
  const extraTagCount = Math.max(0, tags.length - visibleTags.length);
  const hasNote = Boolean(capture.note?.trim());

  const openDetail = (event: MouseEvent<HTMLAnchorElement>) => {
    if (onInspect && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      onInspect(capture);
      return;
    }
    if (!router || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpen?.(capture.id);
    void router.navigate({ to: '/captures/$captureId', params: { captureId: capture.id }, search: filters });
  };

  const age = Math.max(0, Date.now() - new Date(capture.createdAt).getTime());
  const time =
    age < 60_000
      ? '刚刚'
      : age < 3_600_000
        ? `${Math.floor(age / 60_000)} 分钟前`
        : age < 86_400_000
          ? `${Math.floor(age / 3_600_000)} 小时前`
          : age < 604_800_000
            ? `${Math.floor(age / 86_400_000)} 天前`
            : new Date(capture.createdAt).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });

  const monogram = hostMonogram(hostname);
  const isArchived = capture.organizationState === 'archived';
  const isTrashed = Boolean(capture.trashedAt);
  const hasQuickBar =
    Boolean(quickActions) &&
    Boolean(
      isTrashed
        ? quickActions?.onRestore
        : isArchived
          ? quickActions?.onRestore || quickActions?.onTrash
          : quickActions?.onArchive || quickActions?.onLink || quickActions?.onTrash,
    );

  const noteBody = capture.rawText.trim() || capture.note?.trim() || '';
  const hasExplicitTitle = Boolean(capture.userTitle?.trim());

  return (
    <article
      className={`group relative flex min-w-0 flex-col gap-1.5 rounded-[14px] border px-3 py-2.5 transition-colors hover:bg-kb-subtle/50 ${selection?.checked ? 'border-kb-primary ring-3 ring-kb-primary/12' : 'border-kb-line'} ${current ? 'bg-kb-tint/50' : 'bg-kb-surface'}`}
      aria-current={current ? 'true' : undefined}
      data-capture-id={capture.id}
      data-has-preview={hasMedia}
      data-kind={capture.kind}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        {selection ? (
          <>
            <Checkbox
              className={`mt-0.5 shrink-0 ${selection.anyChecked ? '' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100'}`}
              aria-label={`选择：${copy.title}`}
              aria-describedby={selection.limitReached ? limitId : undefined}
              checked={selection.checked}
              disabled={selection.disabled}
              onCheckedChange={() => selection.onToggle(capture.id)}
            />
            {selection.limitReached ? (
              <span className="sr-only" id={limitId}>
                最多选择 50 张卡片
              </span>
            ) : null}
          </>
        ) : null}

        <a
          className="capture-card-detail flex min-w-0 flex-1 gap-3 text-kb-fg no-underline outline-none focus-visible:rounded-lg focus-visible:ring-3 focus-visible:ring-kb-ring"
          href={href}
          aria-label={`打开卡片：${copy.title}`}
          onClick={openDetail}
        >
          {capture.kind === 'link' ? (
            <>
              <div
                className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-kb-subtle text-[13px] font-semibold text-kb-fg-muted"
                ref={previewRef}
              >
                {capture.previewImageAssetId ? (
                  <div
                    className="size-full"
                    data-testid="capture-media"
                    aria-busy={capture.previewStatus === 'pending'}
                  >
                    <CaptureImage key={capture.previewImageAssetId} assetId={capture.previewImageAssetId} />
                  </div>
                ) : monogram ? (
                  <span aria-hidden="true">{monogram}</span>
                ) : (
                  <LinkIcon size={16} aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="m-0 truncate text-[13px] font-semibold leading-5">{copy.title}</h2>
                <p className="m-0 mt-0.5 line-clamp-2 text-[12px] leading-[18px] text-kb-fg-muted">{copy.summary}</p>
              </div>
            </>
          ) : capture.kind === 'image' ? (
            <div className="min-w-0 flex-1" ref={previewRef}>
              {imageAssets.length > 0 && (
                <div
                  className="mb-1.5 flex items-center gap-1.5"
                  data-testid="capture-media"
                  aria-busy={capture.previewStatus === 'pending'}
                >
                  {imageAssets.slice(0, 3).map((assetId, idx) => {
                    const remaining = imageAssets.length - 3;
                    const single = imageAssets.length === 1;
                    return (
                      <div
                        key={assetId}
                        className={`relative grid shrink-0 place-items-center overflow-hidden rounded-[10px] border border-kb-line bg-kb-subtle ${single ? 'h-[84px] w-[140px]' : 'size-[68px]'}`}
                      >
                        <CaptureImage assetId={assetId} alt="" />
                        {idx === 2 && remaining > 0 && (
                          <span className="absolute inset-0 grid place-items-center bg-kb-fg/55 text-xs font-semibold text-kb-surface">
                            +{remaining}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {(hasExplicitTitle || copy.title !== '无标题卡片') && (
                <h2 className="m-0 truncate text-[13px] font-semibold leading-5">{copy.title}</h2>
              )}
              {copy.summary && copy.summary !== '图片' && copy.summary !== copy.title && (
                <p className="m-0 mt-0.5 line-clamp-2 text-[12px] leading-[18px] text-kb-fg-muted">{copy.summary}</p>
              )}
            </div>
          ) : capture.kind === 'quote' ? (
            <div className="min-w-0 flex-1" ref={previewRef}>
              {hasExplicitTitle && (
                <h2 className="m-0 mb-1 truncate text-[13px] font-semibold leading-5">{copy.title}</h2>
              )}
              <div className="border-l-2 border-kb-primary/45 pl-2.5">
                <p className="m-0 line-clamp-3 whitespace-pre-wrap text-[12.5px] leading-[19px] text-kb-fg">
                  {capture.rawText.trim() || copy.summary}
                </p>
              </div>
              {hasNote && (
                <p className="m-0 mt-1 truncate text-[12px] leading-[18px] text-kb-fg-muted">{capture.note!.trim()}</p>
              )}
            </div>
          ) : (
            <div className="min-w-0 flex-1" ref={previewRef}>
              {hasExplicitTitle ? (
                <>
                  <h2 className="m-0 truncate text-[13px] font-semibold leading-5">{copy.title}</h2>
                  {noteBody && (
                    <p className="m-0 mt-0.5 line-clamp-3 whitespace-pre-wrap text-[12.5px] leading-[19px] text-kb-fg-muted">
                      {noteBody}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <h2 className="sr-only">{copy.title}</h2>
                  <p className="m-0 line-clamp-4 whitespace-pre-wrap text-[13px] leading-[20px] text-kb-fg">
                    {noteBody || copy.title}
                  </p>
                </>
              )}
              {imageAssets.length > 0 && (
                <div className="mt-1.5 flex items-center gap-1.5" data-testid="capture-media">
                  {imageAssets.slice(0, 3).map((assetId, idx) => (
                    <div
                      key={assetId}
                      className="relative grid size-[52px] shrink-0 place-items-center overflow-hidden rounded-[8px] border border-kb-line bg-kb-subtle"
                    >
                      <CaptureImage assetId={assetId} alt="" />
                      {idx === 2 && capture.assetIds.length > 3 && (
                        <span className="absolute inset-0 grid place-items-center bg-kb-fg/55 text-[11px] font-semibold text-kb-surface">
                          +{capture.assetIds.length - 3}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </a>

        <div className="flex shrink-0 items-center gap-1 self-start">
          {capture.sourceUrl ? (
            <a
              className="grid size-7 place-items-center rounded-full text-kb-fg-faint transition-colors hover:bg-kb-subtle hover:text-kb-primary pointer-coarse:min-h-11 pointer-coarse:min-w-11"
              href={capture.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              aria-label={`访问来源：${hostname ?? '原始链接'}`}
            >
              <ArrowUpRightIcon size={14} aria-hidden="true" />
            </a>
          ) : null}
        </div>
      </div>

      {/* Meta, linked pages & tags row (siblings of detail link, never nested in <a>) */}
      <div
        className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] leading-[18px] text-kb-fg-faint ${selection ? 'pl-[26px]' : ''}`}
      >
        <span className="truncate">
          {hostname ? `${hostname} · ` : ''}
          {captureSourceLabels[capture.source]} · <time dateTime={capture.createdAt}>{time}</time>
          {capture.kind === 'link' && capture.previewStatus === 'pending' ? ' · 读取网页信息中…' : ''}
          {capture.trashedAt ? ' · 已移入回收站' : ''}
        </span>
        {hasNote && capture.kind !== 'quote' && (
          <span className="inline-flex items-center gap-0.5 text-kb-fg-muted" title="含备注">
            <StickyNote size={11} aria-hidden="true" />
            <span>备注</span>
          </span>
        )}
        {activeLinkCount > 0 && (
          <span
            className="inline-flex max-w-[180px] items-center gap-1 rounded-full bg-kb-tint px-2 py-0 text-[11px] text-kb-tint-fg"
            data-testid="capture-linked-badge"
          >
            <FileText size={11} className="shrink-0" aria-hidden="true" />
            <span className="truncate">
              {activeLinkCount === 1 && firstActiveLink ? firstActiveLink.title : `已关联 ${activeLinkCount} 篇`}
            </span>
          </span>
        )}
        {visibleTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1" aria-label="卡片标签">
            {visibleTags.map(tag => (
              <button
                key={tag}
                type="button"
                onClick={event => {
                  event.stopPropagation();
                  onTagClick?.(tag);
                }}
                className="rounded-full bg-kb-subtle px-2 py-0 text-[11px] text-kb-fg-muted transition-colors hover:bg-kb-tint hover:text-kb-tint-fg"
              >
                #{tag}
              </button>
            ))}
            {extraTagCount > 0 && <span className="text-[11px] text-kb-fg-faint">+{extraTagCount}</span>}
          </div>
        )}
      </div>

      {/* Desktop hover quick triage toolbar (pure Chinese tooltips, no keyboard shortcuts) */}
      {hasQuickBar && (
        <TooltipProvider>
          <div
            role="group"
            aria-label="快捷操作"
            className="pointer-events-none absolute top-2 right-2 z-10 hidden items-center gap-0.5 rounded-full border border-kb-line bg-kb-surface px-1 py-0.5 opacity-0 shadow-kb-card transition-opacity duration-(--kb-dur-fast) group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:flex"
          >
            {isTrashed ? (
              quickActions?.onRestore && (
                <Tooltip content="恢复到收集箱">
                  <IconButton
                    size="sm"
                    label="恢复到收集箱"
                    icon={<ArchiveRestore className="size-3.5" aria-hidden />}
                    disabled={quickActions.disabled}
                    onClick={() => quickActions.onRestore?.(capture)}
                  />
                </Tooltip>
              )
            ) : isArchived ? (
              <>
                {quickActions?.onRestore && (
                  <Tooltip content="恢复到收集箱">
                    <IconButton
                      size="sm"
                      label="恢复到收集箱"
                      icon={<ArchiveRestore className="size-3.5" aria-hidden />}
                      disabled={quickActions.disabled}
                      onClick={() => quickActions.onRestore?.(capture)}
                    />
                  </Tooltip>
                )}
                {quickActions?.onTrash && (
                  <Tooltip content="移入回收站">
                    <IconButton
                      size="sm"
                      label="移入回收站"
                      icon={<Trash2 className="size-3.5" aria-hidden />}
                      disabled={quickActions.disabled}
                      onClick={() => quickActions.onTrash?.(capture)}
                    />
                  </Tooltip>
                )}
              </>
            ) : (
              <>
                {quickActions?.onArchive && (
                  <Tooltip content="归档">
                    <IconButton
                      size="sm"
                      label="归档"
                      icon={<Archive className="size-3.5" aria-hidden />}
                      disabled={quickActions.disabled}
                      onClick={() => quickActions.onArchive?.(capture)}
                    />
                  </Tooltip>
                )}
                {quickActions?.onLink && (
                  <Tooltip content="关联页面">
                    <IconButton
                      size="sm"
                      label="关联页面"
                      icon={<Link2 className="size-3.5" aria-hidden />}
                      disabled={quickActions.disabled}
                      onClick={() => quickActions.onLink?.(capture)}
                    />
                  </Tooltip>
                )}
                {quickActions?.onTrash && (
                  <Tooltip content="移入回收站">
                    <IconButton
                      size="sm"
                      label="移入回收站"
                      icon={<Trash2 className="size-3.5" aria-hidden />}
                      disabled={quickActions.disabled}
                      onClick={() => quickActions.onTrash?.(capture)}
                    />
                  </Tooltip>
                )}
              </>
            )}
          </div>
        </TooltipProvider>
      )}
    </article>
  );
}, areCaptureCardPropsEqual);
