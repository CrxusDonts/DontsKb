import { Badge } from '@dontskb/ui/kit/badge';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { BookOpenCheck, ExternalLink, MessageSquareText, Star } from 'lucide-react';
import { memo } from 'react';
import type { CaptureCard } from '../capture-api';
import {
  type CaptureCardActions,
  CaptureCardActionsBar,
  CaptureImage,
  CaptureKindIcon,
  CardTagList,
  clampedAspectRatio,
  ImageGalleryMedia,
  InlinePinnedBadge,
} from './capture-card-parts';
import { captureCardCopy, captureHostname, captureKindLabels, formatCaptureShortTime } from './capture-copy';

export { type CaptureCardActions, CaptureImage, clampedAspectRatio } from './capture-card-parts';

export function findCaptureCard(root: HTMLElement | null, id: string) {
  return (
    Array.from(root?.querySelectorAll<HTMLElement>('[data-capture-card]') ?? []).find(
      card => card.dataset.captureCard === id,
    ) ?? null
  );
}

export function focusCaptureCard(root: HTMLElement, id: string) {
  const card = findCaptureCard(root, id);
  const target = card?.querySelector<HTMLElement>('[data-capture-open]') ?? root;
  target.focus({ preventScroll: true });
  card?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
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
          ? `group relative flex flex-col first:rounded-t-kb-panel last:rounded-b-kb-panel transition-colors duration-(--kb-dur-fast) after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-[60px] after:h-[0.5px] after:bg-kb-hairline after:content-[''] last:after:hidden ${
              active ? 'bg-kb-well/80' : 'hover:bg-kb-well/45'
            }`
          : `kb-glass-panel group relative flex flex-col overflow-hidden rounded-kb-panel text-kb-ink transition-[box-shadow,transform,background-color] duration-(--kb-dur-fast) motion-safe:hover:-translate-y-[1px] ${
              active ? 'ring-[1.5px] ring-kb-amber' : 'hover:bg-kb-surface/85'
            }`
      }
    >
      <button
        type="button"
        data-capture-open
        aria-label={`打开收集：${title}`}
        onClick={() => onOpen(capture)}
        className={`absolute inset-0 z-0 cursor-pointer appearance-none border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kb-amber ${
          isGroupedRow ? 'rounded-none' : 'rounded-kb-panel'
        }`}
      />

      {capture.pinned && !trashed && hasTopMedia && (
        <span
          aria-label="已星标置顶"
          className="kb-glass-chrome pointer-events-none absolute top-3 left-3 z-10 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-kb-amber"
        >
          <Star size={11} className="fill-current" aria-hidden />
        </span>
      )}

      {actions && <CaptureCardActionsBar capture={capture} trashed={trashed} actions={actions} />}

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
