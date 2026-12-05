import { IconButton } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import {
  Archive,
  ArchiveRestore,
  Image as ImageIcon,
  Link2,
  MoreHorizontal,
  Quote,
  Sparkles,
  Star,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import { clamp } from '../../../ui/format-utils';
import { useProtectedImage } from '../../assets/asset-content';
import type { CaptureAsset, CaptureCard, CaptureTag } from '../capture-api';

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

export function CaptureKindIcon({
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
  return clamp(width / height, 0.55, 2.2);
}

export function CardTagList({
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

export function ImageGalleryMedia({ assets, title }: { assets: readonly CaptureAsset[]; title: string }) {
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

export function InlinePinnedBadge() {
  return (
    <span
      aria-label="已星标置顶"
      className="inline-flex shrink-0 items-center gap-1 rounded-full border-0 bg-kb-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-kb-amber"
    >
      <Star size={11} className="fill-current" aria-hidden />
    </span>
  );
}

export function CaptureCardActionsBar({
  capture,
  trashed,
  actions,
}: {
  capture: CaptureCard;
  trashed: boolean;
  actions: CaptureCardActions;
}) {
  return (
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
                  icon={capture.archived ? <ArchiveRestore size={14} aria-hidden /> : <Archive size={14} aria-hidden />}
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
  );
}
