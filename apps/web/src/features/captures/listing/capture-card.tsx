import { IconButton } from '@dontskb/ui/kit/button';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import {
  Archive,
  ArchiveRestore,
  BookOpenCheck,
  ExternalLink,
  Image as ImageIcon,
  LoaderCircle,
  MessageSquareText,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { memo } from 'react';
import { useProtectedImage } from '../../assets/asset-content';
import type { CaptureAsset, CaptureCard, CaptureTag } from '../capture-api';
import { captureCardCopy, captureHostname, formatCaptureShortTime } from './capture-copy';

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
    <div className="flex size-full items-center justify-center bg-kb-subtle text-kb-fg-faint">
      <ImageIcon size={20} aria-hidden />
    </div>
  );
}

function hostMonogram(hostname: string | null): string {
  if (!hostname) return 'L';
  const clean = hostname.replace(/^www\./i, '');
  const char = clean.match(/[a-zA-Z0-9\p{Script=Han}]/u)?.[0];
  return char ? char.toUpperCase() : 'L';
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
    <div className="relative z-10 flex flex-wrap items-center gap-1 pt-0.5">
      {tags.slice(0, 6).map(tag => (
        <span
          key={`${tag.origin}:${tag.name}`}
          className={`group/tag inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
            tag.origin === 'ai'
              ? 'border-kb-primary/25 bg-kb-tint/65 text-kb-tint-fg'
              : 'border-kb-line bg-kb-subtle text-kb-fg-muted'
          }`}
        >
          <button
            type="button"
            onClick={event => {
              event.stopPropagation();
              onTagClick?.(tag.name);
            }}
            className="inline-flex min-w-0 cursor-pointer appearance-none items-center gap-0.5 truncate border-0 bg-transparent p-0 text-inherit hover:text-kb-fg"
            title={tag.origin === 'ai' ? 'AI 自动标签（点击筛选）' : '点击筛选标签'}
          >
            {tag.origin === 'ai' && (
              <Sparkles size={10} className="shrink-0 text-kb-primary" role="img" aria-label="AI 标签" />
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
              className="grid size-3.5 shrink-0 cursor-pointer appearance-none place-items-center rounded-full border-0 bg-transparent p-0 text-kb-fg-faint opacity-70 hover:bg-kb-fg/10 hover:text-kb-fg sm:opacity-0 sm:group-hover/tag:opacity-100 sm:focus-visible:opacity-100 pointer-coarse:opacity-100"
            >
              <X size={10} aria-hidden />
            </button>
          )}
        </span>
      ))}
      {tags.length > 6 && <span className="text-[11px] text-kb-fg-faint">+{tags.length - 6}</span>}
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
    <div
      className={`grid w-full gap-0.5 overflow-hidden bg-kb-line ${
        visible.length === 2 ? 'grid-cols-2' : 'grid-cols-2'
      }`}
    >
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
            <div className="absolute inset-0 flex items-center justify-center bg-kb-fg/45 text-sm font-medium text-white">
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

export const CaptureCardView = memo(function CaptureCardView({
  capture,
  active = false,
  actions,
  onOpen,
}: {
  capture: CaptureCard;
  active?: boolean;
  actions?: CaptureCardActions | undefined;
  onOpen: (capture: CaptureCard) => void;
}) {
  const { title, summary } = captureCardCopy(capture);
  const hostname = captureHostname(capture);
  const trashed = capture.trashedAt !== null;
  const pendingSnapshot = capture.kind === 'link' && capture.snapshot?.status === 'pending';

  return (
    <article
      data-capture-card={capture.id}
      data-capture-kind={capture.kind}
      className={`group relative flex flex-col overflow-hidden rounded-[12px] border bg-kb-surface transition-[border-color,box-shadow] duration-150 ${
        active
          ? 'border-kb-primary ring-2 ring-kb-primary/20'
          : 'border-kb-line hover:border-kb-line-strong hover:shadow-sm'
      }`}
    >
      {/* 全卡可点击打开详情灯箱，避免嵌套交互元素 */}
      <button
        type="button"
        aria-label={`打开收集：${title}`}
        onClick={() => onOpen(capture)}
        className="absolute inset-0 z-0 cursor-pointer appearance-none rounded-[12px] border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kb-primary"
      />

      {/* 顶部星标徽标（常驻柔和提示） */}
      {capture.pinned && !trashed && (
        <span
          aria-label="已星标置顶"
          className="pointer-events-none absolute top-2 left-2 z-10 inline-flex items-center gap-1 rounded-full bg-kb-surface/90 px-2 py-0.5 text-[11px] font-medium text-kb-primary shadow-xs backdrop-blur-xs"
        >
          <Star size={11} className="fill-current" aria-hidden />
        </span>
      )}

      {/* 悬停轻动作栏：窄屏置于卡片底栏避免遮挡徽标与首行，桌面端悬停浮现并适配触屏 */}
      {actions && (
        <TooltipProvider delayDuration={300}>
          <div className="kb-glass pointer-events-none relative z-20 order-last flex items-center justify-end gap-0.5 border-t border-kb-line/70 px-2 py-1 transition-opacity duration-150 sm:pointer-events-auto sm:order-none sm:absolute sm:top-2 sm:right-2 sm:rounded-full sm:border sm:border-kb-line sm:px-1 sm:py-0.5 sm:shadow-sm sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 pointer-coarse:opacity-100 [&_button]:pointer-events-auto">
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
                      className={capture.pinned ? 'text-kb-primary' : ''}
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
                      className="hover:text-kb-danger"
                      icon={<Trash2 size={14} aria-hidden />}
                    />
                  </Tooltip>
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
                      className="hover:text-kb-danger"
                      icon={<Trash2 size={14} aria-hidden />}
                    />
                  </Tooltip>
                )}
              </>
            )}
          </div>
        </TooltipProvider>
      )}

      {/* 卡片主体（按 4 种卡片类型差异化呈现） */}
      {capture.kind === 'image' && (
        <div className="pointer-events-none relative z-[1] flex flex-col">
          <ImageGalleryMedia assets={capture.assets} title={title} />
          {(capture.title?.trim() ||
            capture.rawText.trim() ||
            capture.enrichment?.imageCaption?.trim() ||
            capture.tags.length > 0 ||
            capture.entryCount > 0) && (
            <div className="flex flex-col gap-2 px-3.5 py-3">
              {capture.title?.trim() && (
                <h3 className="line-clamp-2 text-[14.5px] leading-[1.4] font-medium text-kb-fg">
                  {capture.title.trim()}
                </h3>
              )}
              {(capture.rawText.trim() || capture.enrichment?.imageCaption?.trim()) && (
                <p className="line-clamp-3 text-[13px] leading-[1.55] text-kb-fg-muted">
                  {capture.rawText.trim() || capture.enrichment?.imageCaption?.trim()}
                </p>
              )}
              {capture.entryCount > 0 && capture.latestEntry && (
                <p className="flex items-start gap-1.5 text-[12px] leading-snug text-kb-fg-faint">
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
              className="w-full overflow-hidden border-b border-kb-line bg-kb-subtle"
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
          ) : (
            <div className="flex items-center gap-2.5 border-b border-kb-line/70 bg-kb-subtle/50 px-3.5 py-2.5">
              <span className="grid size-6 shrink-0 place-items-center rounded-md bg-kb-tint text-[11.5px] font-semibold text-kb-tint-fg">
                {hostMonogram(hostname)}
              </span>
              <div className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-medium text-kb-fg-muted">
                  {capture.snapshot?.siteName?.trim() || hostname || '网页链接'}
                </span>
              </div>
              {capture.snapshot?.hasReadableContent && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-kb-tint px-2 py-0.5 text-[10.5px] font-medium text-kb-tint-fg">
                  <BookOpenCheck size={11} aria-hidden />
                  站内可读
                </span>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2 px-3.5 py-3">
            {capture.snapshot?.coverAssetId && (
              <div className="flex items-center justify-between gap-2 text-[11.5px] text-kb-fg-faint">
                <span className="truncate">{capture.snapshot?.siteName?.trim() || hostname || '网页链接'}</span>
                {capture.snapshot?.hasReadableContent && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-kb-tint px-2 py-0.5 text-[10.5px] font-medium text-kb-tint-fg">
                    <BookOpenCheck size={11} aria-hidden />
                    站内可读
                  </span>
                )}
              </div>
            )}

            <h3 className="line-clamp-2 text-[14.5px] leading-[1.45] font-medium text-kb-fg">{title}</h3>

            {summary && summary !== title && (
              <p className="line-clamp-3 text-[13px] leading-[1.58] text-kb-fg-muted">{summary}</p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11.5px] text-kb-fg-faint">
              <span className="flex items-center gap-1.5">
                {pendingSnapshot && (
                  <span className="inline-flex items-center gap-1 text-kb-primary">
                    <LoaderCircle size={11} className="animate-spin motion-reduce:animate-none" aria-hidden />
                    正在生成快照
                  </span>
                )}
                {!pendingSnapshot && <span>{formatCaptureShortTime(capture.createdAt)}</span>}
                {capture.entryCount > 0 && <span>· {capture.entryCount} 条追记</span>}
              </span>
              {capture.sourceUrl && (
                <a
                  href={capture.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                  onClick={event => event.stopPropagation()}
                  className="pointer-events-auto relative z-10 inline-flex items-center gap-0.5 text-kb-fg-muted hover:text-kb-primary"
                  aria-label="打开原始链接"
                >
                  <ExternalLink size={12} aria-hidden />
                </a>
              )}
            </div>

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
        <div className="pointer-events-none relative z-[1] flex flex-col gap-2.5 p-4">
          <blockquote className="line-clamp-6 border-l-2 border-kb-primary/65 pl-3 text-[13.5px] leading-[1.7] text-kb-fg">
            {capture.rawText.trim() || summary}
          </blockquote>
          {capture.title?.trim() && (
            <div className="text-[12.5px] font-medium text-kb-fg-muted">{capture.title.trim()}</div>
          )}
          <div className="flex items-center justify-between gap-2 text-[11.5px] text-kb-fg-faint">
            <span className="truncate">{hostname || formatCaptureShortTime(capture.createdAt)}</span>
            {capture.entryCount > 0 && <span>{capture.entryCount} 条追记</span>}
          </div>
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
          <div className="flex flex-col gap-2.5 p-4">
            {capture.title?.trim() && (
              <h3 className="line-clamp-2 text-[14.5px] leading-[1.4] font-medium text-kb-fg">
                {capture.title.trim()}
              </h3>
            )}
            <p className="line-clamp-[8] whitespace-pre-wrap text-[13.5px] leading-[1.68] text-kb-fg">
              {capture.rawText.trim() || summary}
            </p>
            {(capture.latestEntry || capture.entryCount > 0) && (
              <div className="flex items-start gap-2 rounded-kb-control bg-kb-subtle/80 px-2.5 py-2 text-[12px] leading-[1.5] text-kb-fg-muted">
                <MessageSquareText size={13} className="mt-0.5 shrink-0 text-kb-primary" aria-hidden />
                <div className="min-w-0 flex-1">
                  {capture.latestEntry && <p className="line-clamp-2">{capture.latestEntry.body}</p>}
                  {capture.entryCount > 1 && (
                    <span className="mt-0.5 block text-[11px] text-kb-fg-faint">共 {capture.entryCount} 条追记</span>
                  )}
                </div>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 text-[11.5px] text-kb-fg-faint">
              <span>{formatCaptureShortTime(capture.createdAt)}</span>
            </div>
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
    </article>
  );
});
