import type { CaptureCard, CaptureDetail, CaptureKind } from '../capture-api';

export const captureKindLabels: Record<CaptureKind, string> = {
  note: '想法',
  link: '链接',
  quote: '摘录',
  image: '图片',
};

function parseUrl(value?: string | null): URL | null {
  if (!value) return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

export function captureHostname(capture: Pick<CaptureCard, 'sourceUrl' | 'sourceHostname'>): string | null {
  if (capture.sourceHostname?.trim()) return capture.sourceHostname.trim();
  const parsed = parseUrl(capture.sourceUrl);
  return parsed?.hostname || null;
}

export function captureLinkInput(capture: Pick<CaptureCard, 'sourceUrl' | 'rawText'>): string {
  const raw = capture.rawText.trim();
  const sourceUrl = parseUrl(capture.sourceUrl);
  if (!sourceUrl) return raw;
  return raw
    .split('\n')
    .filter(line => parseUrl(line.trim())?.href !== sourceUrl.href)
    .join('\n')
    .trim();
}

export function captureSnapshotDescription(capture: CaptureCard | CaptureDetail): string {
  const description = capture.snapshot?.description?.trim();
  return description &&
    description !== capture.snapshot?.title?.trim() &&
    description !== capture.title?.trim() &&
    description !== capture.sourceUrl
    ? description
    : '';
}

export function readableCaptureMarkdown(detail: CaptureDetail): string {
  return detail.snapshot?.hasReadableContent ? (detail.snapshot.readableMarkdown?.trim() ?? '') : '';
}

export function captureCardCopy(capture: CaptureCard | CaptureDetail): { title: string; summary: string } {
  const parsedSource = parseUrl(capture.sourceUrl);
  const displayUrl = parseUrl(capture.displayTitle);
  const hostname = captureHostname(capture) || displayUrl?.hostname || null;
  const title =
    capture.title?.trim() ||
    (displayUrl ? '' : capture.displayTitle.trim()) ||
    capture.snapshot?.title?.trim() ||
    hostname ||
    capture.displayTitle.trim() ||
    '无标题卡片';

  const latestBody = 'latestEntry' in capture ? capture.latestEntry?.body.trim() : capture.entries.at(-1)?.body.trim();
  const raw = capture.rawText.trim();
  const sourcePath = parsedSource ? `${parsedSource.pathname}${parsedSource.search}` : '';

  const candidates =
    capture.kind === 'link'
      ? [
          capture.snapshot?.hasReadableContent ? capture.enrichment?.summary?.trim() : null,
          captureSnapshotDescription(capture),
          captureLinkInput(capture),
          latestBody,
        ]
      : capture.kind === 'image'
        ? [raw, capture.enrichment?.imageCaption?.trim(), capture.enrichment?.summary?.trim(), latestBody]
        : [raw, capture.enrichment?.summary?.trim(), latestBody];

  const summary =
    candidates.find(
      value => value && value !== title && value !== capture.sourceUrl && value !== capture.displayTitle,
    ) ||
    (sourcePath && sourcePath !== '/' ? sourcePath : capture.kind === 'link' ? '' : captureKindLabels[capture.kind]);

  return { title, summary };
}

/** 根据时间将列表分组标签格式化为今天 / 昨天 / 本周 / 本月 / 更早。 */
export function captureTimeGroupLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '更早';
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / 86_400_000);
  if (diffDays <= 0) return '今天';
  if (diffDays === 1) return '昨天';
  if (diffDays < 7) return '本周';
  if (date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth()) return '本月';
  return '更早';
}

export function formatCaptureShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString('zh-CN', {
    ...(sameYear ? {} : { year: 'numeric' }),
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
