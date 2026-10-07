import { ArrowUpRightIcon, ImageIcon, LinkIcon, NoteIcon, QuotesIcon } from '@phosphor-icons/react';
import { useRouter } from '@tanstack/react-router';
import { enrichmentLabels } from './capture-enrichment';
import { type MouseEvent, useLayoutEffect, useRef } from 'react';
import { useProtectedImage } from '../assets/asset-content';
import type { Capture, CaptureFilters } from './capture-api';

export const captureKindLabels = { note: '想法', link: '链接', quote: '摘录', image: '图片' } as const;
export const captureSourceLabels = { web: '网页', cli: 'AI / CLI', extension: '浏览器插件' } as const;
const kindIcons = { note: NoteIcon, link: LinkIcon, quote: QuotesIcon, image: ImageIcon };

export function captureCardCopy(capture: Capture): { title: string; summary: string } {
  let source: URL | null = null;
  let displayTitleUrl: URL | null = null;
  try {
    source = capture.sourceUrl ? new URL(capture.sourceUrl) : null;
  } catch {
    source = null;
  }
  try {
    displayTitleUrl = new URL(capture.displayTitle);
  } catch {
    displayTitleUrl = null;
  }
  const title =
    capture.userTitle?.trim() ||
    (displayTitleUrl ? '' : capture.displayTitle.trim()) ||
    capture.previewTitle?.trim() ||
    source?.hostname ||
    '无标题卡片';
  const raw = capture.rawText.trim();
  const sourcePath = source ? `${source.pathname}${source.search}` : '';
  const candidates = [
    capture.note?.trim(),
    capture.enrichment?.summary?.trim(),
    capture.previewDescription?.trim(),
    raw,
  ];
  const summary =
    candidates.find(
      value => value && value !== title && value !== capture.sourceUrl && value !== capture.displayTitle,
    ) || (sourcePath && sourcePath !== '/' ? sourcePath : captureKindLabels[capture.kind]);
  return { title, summary };
}
export function activeCaptureDocumentCount(capture: Capture): number | undefined {
  return (
    capture.organization?.linkedDocumentCount ?? capture.documentLinks?.filter(link => link.status === 'active').length
  );
}
export function CaptureImage({ assetId, alt = '' }: { assetId: string; alt?: string }) {
  const image = useProtectedImage(assetId);
  return image.url ? (
    <img
      className="h-full w-full object-cover"
      src={image.url}
      alt={alt}
      width={80}
      height={80}
      loading="lazy"
      crossOrigin="anonymous"
      referrerPolicy="no-referrer"
      onError={() => image.onError(image.version)}
    />
  ) : (
    <ImageIcon size={24} aria-hidden="true" />
  );
}
export function CaptureCard({
  capture,
  filters = {},
  onOpen,
  onInspect,
}: {
  capture: Capture;
  filters?: CaptureFilters;
  onOpen?: () => void;
  onInspect?: ((capture: Capture) => void) | undefined;
}) {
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
  const Icon = kindIcons[capture.kind];
  let hostname: string | null = null;
  try {
    hostname = capture.sourceUrl ? new URL(capture.sourceUrl).hostname : null;
  } catch {
    hostname = null;
  }
  const imageId = capture.previewImageAssetId ?? (capture.kind === 'image' ? capture.assetIds[0] : undefined);
  const copy = captureCardCopy(capture);
  const activeDocuments = activeCaptureDocumentCount(capture);
  const organization =
    capture.organizationState === 'archived'
      ? '已归档'
      : activeDocuments === undefined
        ? '整理状态待确认'
        : activeDocuments > 0
          ? capture.organization?.generatedDocumentCount
            ? `已生成 ${capture.organization.generatedDocumentCount} 页 · 已关联 ${activeDocuments} 页`
            : `已关联 ${activeDocuments} 页`
          : (capture.organization?.trashedDocumentCount ?? capture.documentLinks?.length)
            ? '关联页面已回收'
            : '未整理';
  const openDetail = (event: MouseEvent<HTMLAnchorElement>) => {
    if (onInspect && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      onInspect(capture);
      return;
    }
    if (!router || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpen?.();
    void router.navigate({ to: '/captures/$captureId', params: { captureId: capture.id }, search: filters });
  };
  return (
    <article
      className="capture-card group flex min-w-0 flex-col overflow-hidden rounded-xl border border-solid border-subtle bg-raised transition-colors duration-[140ms] hover:border-strong focus-within:border-strong"
      data-capture-id={capture.id}
      data-has-preview={Boolean(imageId)}
    >
      <a
        className="capture-card-detail flex-1 px-4 pt-4 pb-3 text-foreground no-underline focus-visible:outline-offset-[-3px]"
        href={href}
        aria-label={`打开卡片：${copy.title}`}
        onClick={openDetail}
      >
        <div className="capture-preview" ref={previewRef}>
          <div className="mb-2 flex items-center gap-2 text-xs text-muted">
            <Icon size={16} className="shrink-0" aria-hidden="true" />
            <span>{captureKindLabels[capture.kind]}</span>
            <span aria-hidden="true">·</span>
            <span>{captureSourceLabels[capture.source]}</span>
            {capture.enrichment ? (
              <span className="ml-auto truncate">{enrichmentLabels[capture.enrichment.status]}</span>
            ) : capture.previewStatus === 'pending' ? (
              <span className="ml-auto truncate">正在补齐预览</span>
            ) : null}
          </div>
          <div className="flex items-start gap-4">
            <div className="min-w-0 flex-1">
              <h2 className="m-0 line-clamp-2 break-words text-base font-semibold leading-6 [overflow-wrap:anywhere]">
                {copy.title}
              </h2>
              <p className="capture-card-summary mb-0 mt-1 line-clamp-2 whitespace-pre-wrap text-sm leading-6 text-muted [overflow-wrap:anywhere]">
                {copy.summary}
              </p>
            </div>
            {imageId ? (
              <div
                className="capture-media relative grid size-20 shrink-0 place-items-center overflow-hidden rounded-lg bg-hover text-muted"
                data-testid="capture-media"
                aria-busy={capture.previewStatus === 'pending'}
              >
                <CaptureImage key={imageId} assetId={imageId} />
              </div>
            ) : null}
          </div>
        </div>
      </a>
      <footer className="capture-card-footer flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-1 text-[0.75rem] text-muted">
        {capture.trashedAt ? (
          <span className="rounded bg-hover px-2 py-1">回收站</span>
        ) : (
          <span className={activeDocuments ? 'text-accent' : ''}>{organization}</span>
        )}
        {!capture.trashedAt ? (
          <a
            className="inline-flex min-h-11 items-center text-accent no-underline hover:underline"
            href={href}
            onClick={openDetail}
            aria-label={`整理卡片：${copy.title}`}
          >
            整理
          </a>
        ) : null}
        {capture.sourceUrl ? (
          <a
            className="inline-flex min-h-11 min-w-0 flex-1 items-center gap-1 text-muted no-underline hover:text-accent"
            href={capture.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            aria-label={`访问来源：${hostname ?? '原始链接'}`}
          >
            <span className="truncate">{hostname ?? '原始链接'}</span>
            <ArrowUpRightIcon size={14} aria-hidden="true" />
          </a>
        ) : null}
        <time className="ml-auto shrink-0 tabular-nums" dateTime={capture.createdAt}>
          {new Date(capture.createdAt).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })}
        </time>
      </footer>
    </article>
  );
}
