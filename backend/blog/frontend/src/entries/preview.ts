import type { BackendComponents } from '@dontskb/api-client';

import { type PreviewContent, initializePreviewNavigation, renderPreviewContent } from '../lib/preview-content';
import { acceptsPreviewMessage, validPreviewNonce } from '../lib/preview-protocol';

const root = document.querySelector<HTMLElement>('#preview-root')!;
const origins: string[] = JSON.parse(root.dataset.appOrigins!);
const nonce = location.hash.slice(1);
const urls: string[] = [];
let generation = 0;
initializePreviewNavigation();
if (validPreviewNonce(nonce) && parent !== window) {
  addEventListener('message', async event => {
    if (!acceptsPreviewMessage(event, parent, origins, nonce)) return;
    const currentGeneration = ++generation;
    const data = event.data as {
      snapshot: BackendComponents['schemas']['PublishingSnapshot'];
      html: string;
      media: { path: string; bytes: ArrayBuffer; mimeType: string }[];
    };
    urls.splice(0).forEach(url => URL.revokeObjectURL(url));
    root.replaceChildren();
    const media = new Map<string, string>();
    for (const file of data.media ?? []) {
      const url = URL.createObjectURL(new Blob([file.bytes], { type: file.mimeType }));
      urls.push(url);
      media.set(file.path, url);
    }
    const snapshot = data.snapshot;
    const article = snapshot.kind === 'post' ? snapshot.metadata : null;
    const site = snapshot.kind === 'site' ? snapshot.site : null;
    const resource = (role: string) => {
      const match = snapshot.resources.find(value => value.role === role && value.key);
      if (!match?.key) return undefined;
      return media.get(
        `/api/v1/publishing/previews/${encodeURIComponent(snapshot.id)}/media/${encodeURIComponent(match.key)}`,
      );
    };
    let content: PreviewContent | null = null;
    if (article) {
      const permittedDownloads = new Map(
        snapshot.resources.filter(file => file.key && file.downloadAllowed).map(file => [file.assetId, file]),
      );
      content = {
        kind: 'post',
        title: article.title,
        summary: article.summary,
        cover: resource('cover'),
        tags: article.tags.map(tag => tag.name),
        readingMinutes: Math.max(1, Math.ceil(Array.from(snapshot.projection.text).length / 500)),
        headings: snapshot.projection.headings,
        downloads: article.downloadAssetIds.flatMap(id => {
          const file = permittedDownloads.get(id);
          return file ? [{ filename: file.filename, size: file.size }] : [];
        }),
      };
    } else if (site) {
      content = { kind: 'site', ...site, avatar: resource('avatar') };
    }
    if (!content) return;
    await renderPreviewContent(root, content, data.html, source =>
      source.startsWith('/api/v1/publishing/previews/') ? media.get(source) : source,
    );
    if (currentGeneration !== generation) return;
    parent.postMessage({ type: 'blog-preview-rendered', nonce }, event.origin);
  });
  // 握手仅发送随机 nonce；接收私有内容时仍校验上面配置的来源列表。
  parent.postMessage({ type: 'blog-preview-ready', nonce }, '*');
}
addEventListener('pagehide', event => {
  if (!event.persisted) urls.forEach(url => URL.revokeObjectURL(url));
});
