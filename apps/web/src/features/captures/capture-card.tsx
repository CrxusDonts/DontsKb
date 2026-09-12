import { ArrowUpRightIcon, ImageIcon, LinkIcon, NoteIcon, QuotesIcon } from '@phosphor-icons/react';
import { useRouter } from '@tanstack/react-router';
import { useLayoutEffect, useRef } from 'react';
import { useProtectedImage } from '../assets/asset-content';
import type { Capture, CaptureFilters } from './capture-api';
import './capture-card.css';

export const captureKindLabels = { note: '想法', link: '链接', quote: '摘录', image: '图片' } as const;
export const captureSourceLabels = { web: '网页', cli: 'AI / CLI', extension: '浏览器插件' } as const;
const kindIcons = { note: NoteIcon, link: LinkIcon, quote: QuotesIcon, image: ImageIcon };
export function CaptureImage({ assetId, alt = '' }: { assetId: string; alt?: string }) {
  const image = useProtectedImage(assetId);
  return image.url ? (
    <img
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
}: {
  capture: Capture;
  filters?: CaptureFilters;
  onOpen?: () => void;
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
  const hostname = capture.sourceUrl ? new URL(capture.sourceUrl).hostname : null;
  const imageId = capture.previewImageAssetId ?? (capture.kind === 'image' ? capture.assetIds[0] : undefined);
  const summary = capture.note || capture.previewDescription || capture.rawText;
  return (
    <article className="capture-card" data-capture-id={capture.id}>
      <a
        className="capture-card-detail"
        href={href}
        aria-label={`打开卡片：${capture.displayTitle}`}
        onClick={event => {
          if (!router || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onOpen?.();
          void router.navigate({
            to: '/captures/$captureId',
            params: { captureId: capture.id },
            search: filters,
          });
        }}
      >
        <div className="capture-preview" ref={previewRef}>
          <div className="capture-card-heading">
            <h2>{capture.displayTitle}</h2>
            <div className="capture-media" data-testid="capture-media" aria-busy={capture.previewStatus === 'pending'}>
              {imageId ? <CaptureImage key={imageId} assetId={imageId} /> : <Icon aria-hidden="true" size={24} />}
              {capture.previewStatus === 'pending' ? (
                <span className="capture-preview-skeleton" aria-hidden="true" />
              ) : null}
            </div>
          </div>
          <p className="capture-card-summary">{summary}</p>
        </div>
        <span className="capture-card-meta">
          {captureKindLabels[capture.kind]} · {captureSourceLabels[capture.source]}
        </span>
        {capture.previewStatus === 'pending' ? <span className="sr-only">正在补齐预览</span> : null}
      </a>
      <footer className="capture-card-footer">
        {capture.sourceUrl ? (
          <a
            href={capture.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            aria-label={`访问来源：${hostname}`}
          >
            <span>{hostname}</span>
            <ArrowUpRightIcon size={14} aria-hidden="true" />
          </a>
        ) : (
          <span>随手记录</span>
        )}
        <time dateTime={capture.createdAt}>
          {new Date(capture.createdAt).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })}
        </time>
      </footer>
    </article>
  );
}
