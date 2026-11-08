import { Checkbox } from '@dontskb/ui/kit/checkbox';
import { useRouter } from '@tanstack/react-router';
import {
  ArrowUpRight as ArrowUpRightIcon,
  Image as ImageIcon,
  Link as LinkIcon,
  Lightbulb as NoteIcon,
  Quote as QuotesIcon,
} from 'lucide-react';
import { type MouseEvent, useId, useLayoutEffect, useRef } from 'react';
import { useProtectedImage } from '../assets/asset-content';
import type { Capture, CaptureFilters } from './capture-api';

export const captureKindLabels = { note: '想法', link: '链接', quote: '摘录', image: '图片' } as const;
export const captureSourceLabels = {
  web: 'Web',
  cli: 'CLI',
  extension: '浏览器扩展',
  agent: 'Agent',
} as const;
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
  const candidates = [capture.note?.trim(), capture.previewDescription?.trim(), raw];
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
      width={54}
      height={54}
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
  current = false,
  selection,
}: {
  capture: Capture;
  current?: boolean;
  selection?:
    | { checked: boolean; anyChecked: boolean; disabled: boolean; limitReached?: boolean; onToggle: () => void }
    | undefined;
  filters?: CaptureFilters;
  onOpen?: () => void;
  onInspect?: ((capture: Capture) => void) | undefined;
}) {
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
  const Icon = kindIcons[capture.kind];
  let hostname: string | null = null;
  try {
    hostname = capture.sourceUrl ? new URL(capture.sourceUrl).hostname : null;
  } catch {
    hostname = null;
  }
  const imageId = capture.previewImageAssetId ?? (capture.kind === 'image' ? capture.assetIds[0] : undefined);
  const copy = captureCardCopy(capture);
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
  return (
    <article
      className={`group flex min-w-0 gap-3 rounded-[14px] border px-3 py-2.5 transition-colors hover:bg-kb-subtle/50 ${selection?.checked ? 'border-kb-primary ring-3 ring-kb-primary/12' : 'border-kb-line'} ${current ? 'bg-kb-tint/50' : ''}`}
      aria-current={current ? 'true' : undefined}
      data-capture-id={capture.id}
      data-has-preview={Boolean(imageId)}
      data-kind={capture.kind}
    >
      {selection ? (
        <>
          <Checkbox
            className={`mt-0.5 shrink-0 ${selection.anyChecked ? '' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100'}`}
            aria-label={`选择：${copy.title}`}
            aria-describedby={selection.limitReached ? limitId : undefined}
            checked={selection.checked}
            disabled={selection.disabled}
            onCheckedChange={selection.onToggle}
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
        <div
          className="grid size-[54px] shrink-0 place-items-center overflow-hidden rounded-[10px] bg-kb-subtle text-kb-fg-faint"
          ref={previewRef}
        >
          {imageId ? (
            <div className="size-full" data-testid="capture-media" aria-busy={capture.previewStatus === 'pending'}>
              <CaptureImage key={imageId} assetId={imageId} />
            </div>
          ) : (
            <Icon size={18} aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="m-0 truncate text-[13px] font-semibold leading-5">{copy.title}</h2>
          <p className="m-0 line-clamp-2 text-[12px] leading-[18px] text-kb-fg-muted">{copy.summary}</p>
          <div className="mt-0.5 truncate text-[11.5px] leading-[18px] text-kb-fg-faint">
            {hostname ? `${hostname} · ` : ''}
            {captureSourceLabels[capture.source]} · <time dateTime={capture.createdAt}>{time}</time>
            {capture.trashedAt ? ' · 已移入回收站' : ''}
          </div>
        </div>
      </a>
      {capture.sourceUrl ? (
        <a
          className="self-start text-kb-fg-faint hover:text-kb-primary pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          href={capture.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
          aria-label={`访问来源：${hostname ?? '原始链接'}`}
        >
          <ArrowUpRightIcon size={14} aria-hidden="true" />
        </a>
      ) : null}
    </article>
  );
}
