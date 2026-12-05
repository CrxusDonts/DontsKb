import { Badge } from '@dontskb/ui/kit/badge';
import { IconButton } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import {
  Archive,
  ArchiveRestore,
  BookOpenCheck,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  MessageSquareText,
  MoreHorizontal,
  Quote,
  Sparkles,
  Star,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import { memo } from 'react';
import { useProtectedImage } from '../../assets/asset-content';
import type { CaptureAsset, CaptureCard, CaptureTag } from '../capture-api';
import { captureCardCopy, captureHostname, captureKindLabels, formatCaptureShortTime } from './capture-copy';

export function CaptureImage({
  assetId,
  alt = '',
  width,
  height,
  className = 'h-full w-full object-cover',
}: {
  assetId: string;
  alt?: string;
  width?: number | null | undefined;
  height?: number | null | undefined;
  className?: string;
}) {
  const image = useProtectedImage(assetId);
  return image.url ? (
    <img
      className={className}
      src={image.url}
      alt={alt}
      width={width ?? 84}
      height={height ?? 84}
      loading="lazy"
      decoding="async"
      crossOrigin="anonymous"
      referrerPolicy="no-referrer"
      onError={() => image.onError(image.version)}
    />
  ) : (
    <div className="flex size-full items-center justify-center bg-kb-well text-kb-ink-3">
      <ImageIcon size={20} aria-hidden />
    </div>
  );
}

function CaptureKindIcon({
  kind,
  className = 'size-3.5 shrink-0 text-kb-ink-2',
}: {
  kind: CaptureCard['kind'];
  className?: string;
}) {
  switch (kind) {
    case 'link':
      return <Link2 className={className} aria-hidden />;
    case 'quote':
      return <Quote className={className} aria-hidden />;
    case 'image':
      return <ImageIcon className={className} aria-hidden />;
    default:
      return <StickyNote className={className} aria-hidden />;
  }
}

export function clampedAspectRatio(width?: number | null, height?: number | null, fallback = 4 / 3): number {
  if (!width || !height || width <= 0 || height <= 0) return fallback;
  return Math.max(0.55, Math.min(2.2, width / height));
}

function CardTagList({
  tags,
  onTagClick,
  onRemoveTag,
}: {
  tags: readonly CaptureTag[];
  onTagClick?: ((name: string) => void) | undefined;
  onRemoveTag?: ((name: string) => void) | undefined;
}) {
  if (!tags.length) return null;
  return (
    <div className="relative z-10 flex flex-wrap items-center gap-1.5 pt-0.5">
      {tags.slice(0, 6).map(tag => (
        <span
          key={`${tag.origin}:${tag.name}`}
          className={`group/tag inline-flex h-6 max-w-full items-center gap-1 rounded-full border-0 px-2.5 text-[11.5px] transition-colors ${
            tag.origin === 'ai' ? 'bg-kb-accent-soft text-kb-accent-fg' : 'bg-kb-well text-kb-ink-2'
          }`}
        >
          <button
            type="button"
            onClick={event => {
              event.stopPropagation();
              onTagClick?.(tag.name);
            }}
            className="inline-flex min-w-0 cursor-pointer appearance-none items-center gap-0.5 truncate border-0 bg-transparent p-0 text-inherit hover:text-kb-ink"
            title={tag.origin === 'ai' ? 'AI 自动标签（点击筛选）' : '点击筛选标签'}
          >
            {tag.origin === 'ai' && (
              <Sparkles size={10} className="shrink-0 text-kb-amber" role="img" aria-label="AI 标签" />
            )}
            <span className="truncate">#{tag.name}</span>
          </button>
          {onRemoveTag && (
            <button
              type="button"
              aria-label={`移除标签 ${tag.name}`}
              onClick={event => {
                event.stopPropagation();
                onRemoveTag(tag.name);
              }}
              className="hidden size-3.5 shrink-0 cursor-pointer appearance-none place-items-center rounded-full border-0 bg-transparent p-0 text-kb-ink-3 opacity-0 hover:bg-kb-hover hover:text-kb-ink sm:grid sm:group-hover/tag:opacity-100 sm:focus-visible:opacity-100"
            >
              <X size={10} aria-hidden />
            </button>
          )}
        </span>
      ))}
      {tags.length > 6 && <span className="kb-tabular text-[11px] text-kb-ink-3">+{tags.length - 6}</span>}
    </div>
  );
}

function ImageGalleryMedia({ assets, title }: { assets: readonly CaptureAsset[]; title: string }) {
  if (!assets.length) return null;
  if (assets.length === 1) {
    const first = assets[0]!;
    const ratio = clampedAspectRatio(first.width, first.height, 4 / 3);
    return (
      <div className="w-full overflow-hidden bg-kb-subtle" style={{ aspectRatio: String(ratio) }}>
        <CaptureImage
          assetId={first.assetId}
          width={first.width}
          height={first.height}
          alt={title}
          className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.015]"
        />
      </div>
    );
  }
  const visible = assets.slice(0, 4);
  const extra = assets.length - visible.length;
  return (
    <div className="grid w-full grid-cols-2 gap-0.5 overflow-hidden bg-kb-surface">
      {visible.map((asset, index) => (
        <div
          key={asset.assetId}
          className={`relative overflow-hidden bg-kb-subtle ${
            visible.length === 3 && index === 0 ? 'col-span-2 aspect-[16/9]' : 'aspect-[4/3]'
          }`}
        >
          <CaptureImage
            assetId={asset.assetId}
            width={asset.width}
            height={asset.height}
            alt={`${title} (${index + 1})`}
            className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
          {extra > 0 && index === visible.length - 1 && (
            <div className="absolute inset-0 flex items-center justify-center bg-kb-float-bg/70 text-sm font-medium text-kb-float-fg">
              +{extra}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export interface CaptureCardActions {
  disabled?: boolean;
  onPinToggle?: ((capture: CaptureCard) => void) | undefined;
  onArchiveToggle?: ((capture: CaptureCard) => void) | undefined;
  onTrash?: ((capture: CaptureCard) => void) | undefined;
  onRestore?: ((capture: CaptureCard) => void) | undefined;
  onDeletePermanently?: ((capture: CaptureCard) => void) | undefined;
  onTagClick?: ((tag: string) => void) | undefined;
  onRemoveTag?: ((capture: CaptureCard, tagName: string) => void) | undefined;
}

function InlinePinnedBadge() {
  return (
    <span
      aria-label="已星标置顶"
      className="inline-flex shrink-0 items-center gap-1 rounded-full border-0 bg-kb-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-kb-amber"
    >
      <Star size={11} className="fill-current" aria-hidden />
    </span>
  );
}

export const CaptureCardView = memo(function CaptureCardView({
  capture,
  active = false,
  variant = 'card',
  actions,
  onOpen,
}: {
  capture: CaptureCard;
  active?: boolean;
  variant?: 'card' | 'grouped-row';
  actions?: CaptureCardActions | undefined;
  onOpen: (capture: CaptureCard) => void;
}) {
  const { title, summary } = captureCardCopy(capture);
  const hostname = captureHostname(capture);
  const trashed = capture.trashedAt !== null;
  const pendingSnapshot = capture.kind === 'link' && capture.snapshot?.status === 'pending';
  const isGroupedRow = variant === 'grouped-row';
  const showImageMetadata =
    capture.kind === 'image' &&
    Boolean(
      capture.title?.trim() ||
        capture.rawText.trim() ||
        capture.enrichment?.imageCaption?.trim() ||
        capture.tags.length > 0 ||
        capture.entryCount > 0,
    );
  const hasTopMedia =
    !isGroupedRow &&
    ((capture.kind === 'image' && (capture.assets.length > 0 || !showImageMetadata)) ||
      (capture.kind === 'link' && Boolean(capture.snapshot?.coverAssetId)) ||
      (capture.kind === 'note' && capture.assets.length > 0));
  const showPinnedInline = capture.pinned && !trashed && !hasTopMedia;
  const leadingThumbAssetId =
    capture.kind === 'link' ? (capture.snapshot?.coverAssetId ?? null) : (capture.assets[0]?.assetId ?? null);

  return (
    <article
      data-capture-card={capture.id}
      data-capture-kind={capture.kind}
      data-active={active ? 'true' : undefined}
      className={
        isGroupedRow
          ? `group relative flex flex-col transition-colors duration-(--kb-dur-fast) after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-[60px] after:h-[0.5px] after:bg-kb-hairline after:content-[''] last:after:hidden ${
              active ? 'bg-kb-well/80' : 'hover:bg-kb-well/45'
            }`
          : `kb-glass-panel group relative flex flex-col overflow-hidden rounded-kb-panel text-kb-ink transition-[box-shadow,transform,background-color] duration-(--kb-dur-fast) motion-safe:hover:-translate-y-[1px] ${
              active ? 'ring-[1.5px] ring-kb-amber' : 'hover:bg-kb-surface/85'
            }`
      }
    >
      {/* 全卡可点击打开详情阅读面板，避免嵌套交互元素 */}
      <button
        type="button"
        aria-label={`打开收集：${title}`}
        onClick={() => onOpen(capture)}
        className={`absolute inset-0 z-0 cursor-pointer appearance-none border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kb-amber ${
          isGroupedRow ? 'rounded-none' : 'rounded-kb-panel'
        }`}
      />

      {/* 顶部星标徽标：仅在顶部存在图片媒体时叠放于图片左上角，无图卡片置于标题元数据行内避免遮挡 */}
      {capture.pinned && !trashed && hasTopMedia && (
        <span
          aria-label="已星标置顶"
          className="kb-glass-chrome pointer-events-none absolute top-3 left-3 z-10 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-kb-amber"
        >
          <Star size={11} className="fill-current" aria-hidden />
        </span>
      )}

      {/* 轻动作栏：移动端右上角紧凑「星标 + ⋯」，桌面端悬停浮现磨砂胶囊操作栏 */}
      {actions && (
        <TooltipProvider delayDuration={300}>
          <div className="kb-glass-chrome pointer-events-auto absolute top-2.5 right-2.5 z-20 flex items-center gap-0.5 rounded-full p-0.5 transition-opacity duration-(--kb-dur-fast) sm:px-1 sm:py-0.5 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
            {!trashed ? (
              <>
                {actions.onPinToggle && (
                  <Tooltip content={capture.pinned ? '取消星标' : '星标置顶'}>
                    <IconButton
                      size="sm"
                      label={capture.pinned ? '取消星标' : '星标置顶'}
                      disabled={actions.disabled}
                      onClick={event => {
                        event.stopPropagation();
                        actions.onPinToggle?.(capture);
                      }}
                      className={capture.pinned ? 'text-kb-amber' : ''}
                      icon={<Star size={14} className={capture.pinned ? 'fill-current' : ''} aria-hidden />}
                    />
                  </Tooltip>
                )}
                {actions.onArchiveToggle && (
                  <Tooltip content={capture.archived ? '取消归档' : '归档'}>
                    <IconButton
                      size="sm"
                      label={capture.archived ? '取消归档' : '归档'}
                      disabled={actions.disabled}
                      onClick={event => {
                        event.stopPropagation();
                        actions.onArchiveToggle?.(capture);
                      }}
                      className="hidden sm:inline-flex"
                      icon={
                        capture.archived ? <ArchiveRestore size={14} aria-hidden /> : <Archive size={14} aria-hidden />
                      }
                    />
                  </Tooltip>
                )}
                {actions.onTrash && (
                  <Tooltip content="移入回收站">
                    <IconButton
                      size="sm"
                      label="移入回收站"
                      disabled={actions.disabled}
                      onClick={event => {
                        event.stopPropagation();
                        actions.onTrash?.(capture);
                      }}
                      className="hidden hover:text-kb-danger sm:inline-flex"
                      icon={<Trash2 size={14} aria-hidden />}
                    />
                  </Tooltip>
                )}
                {(actions.onArchiveToggle || actions.onTrash) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <IconButton
                        size="sm"
                        label="卡片更多操作"
                        disabled={actions.disabled}
                        onClick={event => event.stopPropagation()}
                        className="sm:hidden"
                        icon={<MoreHorizontal size={14} aria-hidden />}
                      />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" onClick={event => event.stopPropagation()}>
                      {actions.onArchiveToggle && (
                        <DropdownMenuItem onSelect={() => actions.onArchiveToggle?.(capture)}>
                          {capture.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
                          <span>{capture.archived ? '取消归档' : '归档'}</span>
                        </DropdownMenuItem>
                      )}
                      {actions.onTrash && (
                        <DropdownMenuItem tone="danger" onSelect={() => actions.onTrash?.(capture)}>
                          <Trash2 aria-hidden />
                          <span>移入回收站</span>
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </>
            ) : (
              <>
                {actions.onRestore && (
                  <Tooltip content="恢复">
                    <IconButton
                      size="sm"
                      label="恢复"
                      disabled={actions.disabled}
                      onClick={event => {
                        event.stopPropagation();
                        actions.onRestore?.(capture);
                      }}
                      className="hidden sm:inline-flex"
                      icon={<ArchiveRestore size={14} aria-hidden />}
                    />
                  </Tooltip>
                )}
                {actions.onDeletePermanently && (
                  <Tooltip content="永久删除">
                    <IconButton
                      size="sm"
                      label="永久删除"
                      disabled={actions.disabled}
                      onClick={event => {
                        event.stopPropagation();
                        actions.onDeletePermanently?.(capture);
                      }}
                      className="hidden hover:text-kb-danger sm:inline-flex"
                      icon={<Trash2 size={14} aria-hidden />}
                    />
                  </Tooltip>
                )}
                {(actions.onRestore || actions.onDeletePermanently) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <IconButton
                        size="sm"
                        label="卡片更多操作"
                        disabled={actions.disabled}
                        onClick={event => event.stopPropagation()}
                        className="sm:hidden"
                        icon={<MoreHorizontal size={14} aria-hidden />}
                      />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" onClick={event => event.stopPropagation()}>
                      {actions.onRestore && (
                        <DropdownMenuItem onSelect={() => actions.onRestore?.(capture)}>
                          <ArchiveRestore aria-hidden />
                          <span>恢复</span>
                        </DropdownMenuItem>
                      )}
                      {actions.onDeletePermanently && (
                        <DropdownMenuItem tone="danger" onSelect={() => actions.onDeletePermanently?.(capture)}>
                          <Trash2 aria-hidden />
                          <span>永久删除</span>
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </>
            )}
          </div>
        </TooltipProvider>
      )}

      {/* 卡片主体：时间流/移动端使用 Native 60px-inset 分组行，桌面瀑布流使用 26px 磨砂卡片 */}
      {isGroupedRow ? (
        <div className="pointer-events-none relative z-[1] flex items-start gap-3 px-4 py-3.5">
          <div className="flex size-8 shrink-0 items-center justify-center pt-0.5">
            {leadingThumbAssetId ? (
              <div className="size-8 overflow-hidden rounded-kb-ribbon border-[0.5px] border-kb-hairline bg-kb-well">
                <CaptureImage assetId={leadingThumbAssetId} alt={title} className="size-full object-cover" />
              </div>
            ) : (
              <CaptureKindIcon kind={capture.kind} className="size-[18px] shrink-0 text-kb-ink-2" />
            )}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className={`flex items-center justify-between gap-2 ${actions ? 'pr-16 sm:pr-0' : ''}`}>
              <div className="flex min-w-0 items-center gap-1.5">
                {showPinnedInline && <InlinePinnedBadge />}
                <h3 className="m-0 truncate font-kb-ui text-[15px] leading-snug font-semibold text-kb-ink">{title}</h3>
              </div>
              <span className="kb-tabular shrink-0 text-[12px] text-kb-ink-3">
                {pendingSnapshot ? '抓取中…' : formatCaptureShortTime(capture.createdAt)}
              </span>
            </div>
            {capture.kind === 'quote' ? (
              <blockquote className="m-0 line-clamp-2 border-l-2 border-kb-amber/70 pl-2.5 text-[13.5px] leading-relaxed text-kb-ink-2">
                {capture.rawText.trim() || summary}
              </blockquote>
            ) : (
              (() => {
                const body = capture.kind === 'note' ? capture.rawText.trim() || summary : summary;
                return body && body !== title ? (
                  <p className="m-0 line-clamp-2 text-[13.5px] leading-relaxed text-kb-ink-2">{body}</p>
                ) : null;
              })()
            )}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-kb-ink-3">
              <span>{captureKindLabels[capture.kind]}</span>
              {(capture.snapshot?.siteName?.trim() || hostname) && (
                <>
                  <span aria-hidden>·</span>
                  <span className="max-w-[160px] truncate">{capture.snapshot?.siteName?.trim() || hostname}</span>
                </>
              )}
              {capture.snapshot?.hasReadableContent && (
                <Badge tone="neutral" className="h-5 rounded-full px-2 text-[10.5px]">
                  <BookOpenCheck size={11} aria-hidden />
                  站内可读
                </Badge>
              )}
              {capture.entryCount > 0 && <span className="kb-tabular">{capture.entryCount} 条追记</span>}
            </div>
            {capture.tags.length > 0 && (
              <div className="pointer-events-auto">
                <CardTagList
                  tags={capture.tags}
                  onTagClick={actions?.onTagClick}
                  onRemoveTag={actions?.onRemoveTag ? name => actions.onRemoveTag?.(capture, name) : undefined}
                />
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {capture.kind === 'image' && (
            <div className="pointer-events-none relative z-[1] flex flex-col">
              <ImageGalleryMedia assets={capture.assets} title={title} />
              {showImageMetadata && (
                <div className="flex flex-col gap-2 px-4.5 py-3.5">
                  <div className="flex items-center justify-between gap-2 text-[11.5px] text-kb-ink-3">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      {showPinnedInline && <InlinePinnedBadge />}
                      <CaptureKindIcon kind="image" className="size-3.5 shrink-0 text-kb-ink-2" />
                      <span>{captureKindLabels.image}</span>
                    </span>
                    <span className="kb-tabular">{formatCaptureShortTime(capture.createdAt)}</span>
                  </div>
                  {capture.title?.trim() && (
                    <h3 className="m-0 line-clamp-2 font-kb-ui text-[15px] leading-[1.4] font-semibold text-kb-ink">
                      {capture.title.trim()}
                    </h3>
                  )}
                  {(capture.rawText.trim() || capture.enrichment?.imageCaption?.trim()) && (
                    <p className="m-0 line-clamp-3 text-[13px] leading-[1.6] text-kb-ink-2">
                      {capture.rawText.trim() || capture.enrichment?.imageCaption?.trim()}
                    </p>
                  )}
                  {capture.entryCount > 0 && capture.latestEntry && (
                    <p className="m-0 flex items-start gap-1.5 text-[12px] leading-snug text-kb-ink-3">
                      <MessageSquareText size={12} className="mt-0.5 shrink-0" aria-hidden />
                      <span className="line-clamp-1">{capture.latestEntry.body}</span>
                    </p>
                  )}
                  <div className="pointer-events-auto">
                    <CardTagList
                      tags={capture.tags}
                      onTagClick={actions?.onTagClick}
                      onRemoveTag={actions?.onRemoveTag ? name => actions.onRemoveTag?.(capture, name) : undefined}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {capture.kind === 'link' && (
            <div className="pointer-events-none relative z-[1] flex flex-col">
              {capture.snapshot?.coverAssetId ? (
                <div
                  className="w-full overflow-hidden bg-kb-well"
                  style={{
                    aspectRatio: String(
                      clampedAspectRatio(capture.snapshot.coverWidth, capture.snapshot.coverHeight, 16 / 9),
                    ),
                  }}
                >
                  <CaptureImage
                    assetId={capture.snapshot.coverAssetId}
                    width={capture.snapshot.coverWidth}
                    height={capture.snapshot.coverHeight}
                    alt={title}
                    className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.015]"
                  />
                </div>
              ) : null}

              <div className="flex flex-col gap-2 px-4.5 py-4">
                <div
                  className={`flex items-center justify-between gap-2 text-[12px] text-kb-ink-2 ${!hasTopMedia && actions ? 'pr-16 sm:pr-0' : ''}`}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    {showPinnedInline && <InlinePinnedBadge />}
                    <CaptureKindIcon kind="link" className="size-3.5 shrink-0 text-kb-ink-2" />
                    <span className="inline-flex min-w-0 items-center gap-1 truncate text-[12px] text-kb-ink-2">
                      <span>{captureKindLabels.link}</span>
                      <span aria-hidden>·</span>
                      <span className="truncate">{capture.snapshot?.siteName?.trim() || hostname || '网页链接'}</span>
                    </span>
                    {capture.snapshot?.hasReadableContent && (
                      <Badge tone="neutral" className="h-5 rounded-full px-2 text-[10.5px]">
                        <BookOpenCheck size={11} aria-hidden />
                        站内可读
                      </Badge>
                    )}
                  </div>
                  <span className="kb-tabular shrink-0 text-[11.5px] text-kb-ink-3">
                    {pendingSnapshot ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-kb-accent-soft px-2 py-0.5 text-kb-accent-fg">
                        <Spinner />
                        正在生成快照
                      </span>
                    ) : (
                      formatCaptureShortTime(capture.createdAt)
                    )}
                  </span>
                </div>

                <h3 className="m-0 line-clamp-2 font-kb-ui text-[15.5px] leading-[1.4] font-semibold text-kb-ink">
                  {title}
                </h3>

                {summary && summary !== title && (
                  <p className="m-0 line-clamp-3 text-[13px] leading-[1.6] text-kb-ink-2">{summary}</p>
                )}

                {(capture.entryCount > 0 || capture.sourceUrl) && (
                  <div className="flex items-center justify-between gap-2 pt-0.5 text-[11.5px] text-kb-ink-3">
                    <span className="kb-tabular">{capture.entryCount > 0 ? `${capture.entryCount} 条追记` : ''}</span>
                    {capture.sourceUrl && (
                      <a
                        href={capture.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerPolicy="no-referrer"
                        onClick={event => event.stopPropagation()}
                        className="pointer-events-auto relative z-10 inline-flex items-center gap-0.5 text-kb-ink-2 transition-colors hover:text-kb-amber"
                        aria-label="打开原始链接"
                      >
                        <ExternalLink size={12} aria-hidden />
                      </a>
                    )}
                  </div>
                )}

                <div className="pointer-events-auto">
                  <CardTagList
                    tags={capture.tags}
                    onTagClick={actions?.onTagClick}
                    onRemoveTag={actions?.onRemoveTag ? name => actions.onRemoveTag?.(capture, name) : undefined}
                  />
                </div>
              </div>
            </div>
          )}

          {capture.kind === 'quote' && (
            <div className="pointer-events-none relative z-[1] flex flex-col gap-2 px-4.5 py-4">
              <div
                className={`flex items-center justify-between gap-2 text-[11.5px] text-kb-ink-2 ${actions ? 'pr-16 sm:pr-0' : ''}`}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  {showPinnedInline && <InlinePinnedBadge />}
                  <CaptureKindIcon kind="quote" className="size-3.5 shrink-0 text-kb-ink-2" />
                  <span className="inline-flex min-w-0 items-center gap-1 truncate">
                    <span>{captureKindLabels.quote}</span>
                    <span aria-hidden>·</span>
                    <span className="truncate">{hostname || '读书摘录'}</span>
                  </span>
                </div>
                <span className="kb-tabular shrink-0 text-kb-ink-3">{formatCaptureShortTime(capture.createdAt)}</span>
              </div>
              {capture.title?.trim() && (
                <div className="font-kb-ui text-[15px] font-semibold text-kb-ink">{capture.title.trim()}</div>
              )}
              <blockquote className="m-0 line-clamp-6 border-l-2 border-kb-amber/75 pl-3.5 font-kb-ui text-[14px] leading-[1.7] text-kb-ink">
                {capture.rawText.trim() || summary}
              </blockquote>
              {capture.entryCount > 0 && (
                <div className="kb-tabular text-[11.5px] text-kb-ink-3">{capture.entryCount} 条追记</div>
              )}
              <div className="pointer-events-auto">
                <CardTagList
                  tags={capture.tags}
                  onTagClick={actions?.onTagClick}
                  onRemoveTag={actions?.onRemoveTag ? name => actions.onRemoveTag?.(capture, name) : undefined}
                />
              </div>
            </div>
          )}

          {capture.kind === 'note' && (
            <div className="pointer-events-none relative z-[1] flex flex-col">
              {capture.assets.length > 0 && <ImageGalleryMedia assets={capture.assets} title={title} />}
              <div className="flex flex-col gap-2 px-4.5 py-4">
                <div
                  className={`flex items-center justify-between gap-2 text-[11.5px] text-kb-ink-2 ${!hasTopMedia && actions ? 'pr-16 sm:pr-0' : ''}`}
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    {showPinnedInline && <InlinePinnedBadge />}
                    <CaptureKindIcon kind="note" className="size-3.5 shrink-0 text-kb-ink-2" />
                    <span>{captureKindLabels.note} · 随手记</span>
                  </span>
                  <span className="kb-tabular text-kb-ink-3">{formatCaptureShortTime(capture.createdAt)}</span>
                </div>
                {capture.title?.trim() && (
                  <h3 className="m-0 line-clamp-2 font-kb-ui text-[15px] leading-[1.4] font-semibold text-kb-ink">
                    {capture.title.trim()}
                  </h3>
                )}
                <p className="m-0 line-clamp-[8] whitespace-pre-wrap text-[13.5px] leading-[1.65] text-kb-ink-2">
                  {capture.rawText.trim() || summary}
                </p>
                {(capture.latestEntry || capture.entryCount > 0) && (
                  <div className="flex items-start gap-2 rounded-kb-ribbon border-0 bg-kb-well/80 px-3 py-2 text-[12px] leading-[1.5] text-kb-ink-2">
                    <MessageSquareText size={13} className="mt-0.5 shrink-0 text-kb-ink-2" aria-hidden />
                    <div className="min-w-0 flex-1">
                      {capture.latestEntry && <p className="m-0 line-clamp-2">{capture.latestEntry.body}</p>}
                      {capture.entryCount > 1 && (
                        <span className="kb-tabular mt-0.5 block text-[11px] text-kb-ink-3">
                          共 {capture.entryCount} 条追记
                        </span>
                      )}
                    </div>
                  </div>
                )}
                <div className="pointer-events-auto">
                  <CardTagList
                    tags={capture.tags}
                    onTagClick={actions?.onTagClick}
                    onRemoveTag={actions?.onRemoveTag ? name => actions.onRemoveTag?.(capture, name) : undefined}
                  />
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </article>
  );
});
