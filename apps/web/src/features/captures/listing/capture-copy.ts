import type { Capture } from '../capture-api';

export const captureKindLabels = { note: '想法', link: '链接', quote: '摘录', image: '图片' } as const;
export const captureSourceLabels = {
  web: 'Web',
  cli: 'CLI',
  extension: '浏览器扩展',
  agent: 'Agent',
} as const;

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
