import type { JavaCaptureInput } from '@dontskb/sdk/java';
export interface PageMetadata {
  url: string;
  title: string | null;
  description: string | null;
  siteName: string | null;
  selection: string | null;
}
/** Self-contained for chrome.scripting serialization; never inspect page storage,
 * forms, scripts or HTML. Text is data, never rendered as HTML in the popup. */
export function readPageMetadata(doc: Document = document): PageMetadata {
  const bounded = (text: string | null | undefined, limit: number) =>
    text?.trim() ? [...text.trim()].slice(0, limit).join('') : null;
  const meta = (selector: string) => doc.querySelector<HTMLMetaElement>(selector)?.content;
  return {
    url: doc.location.href,
    title: bounded(meta('meta[property="og:title"]') || doc.title, 300),
    description: bounded(meta('meta[property="og:description"]') || meta('meta[name="description"]'), 2000),
    siteName: bounded(meta('meta[property="og:site_name"]'), 200),
    selection: doc.activeElement?.matches('input, textarea, [contenteditable]')
      ? null
      : bounded(doc.getSelection()?.toString(), 20001),
  };
}
export function toCaptureInput(page: PageMetadata, note: string, clientOperationId: string): JavaCaptureInput {
  let url: URL;
  try {
    url = new URL(page.url);
  } catch {
    throw new Error('PAGE_UNAVAILABLE');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || [...page.url].length > 4096)
    throw new Error('PAGE_UNAVAILABLE');
  if ([...(page.selection ?? '')].length > 20000) throw new Error('SELECTION_TOO_LONG');
  return {
    clientOperationId,
    source: 'extension',
    sourceUrl: page.url,
    rawText: page.selection ?? '',
    note,
    ...(page.title ? { userTitle: page.title } : {}),
    assetIds: [],
  };
}
/** Call only from popup activation or an explicit selection-menu event. */
export async function readTabMetadata(tabId: number, frameId?: number) {
  const results = await chrome.scripting.executeScript({
    target: { tabId, ...(frameId !== undefined ? { frameIds: [frameId] } : {}) },
    func: readPageMetadata,
  });
  const page = results[0]?.result;
  if (!page) throw new Error('PAGE_UNAVAILABLE');
  return page;
}
