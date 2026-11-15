import { acceptsPreviewMessage, validPreviewNonce } from '../lib/preview-protocol';

import { createSocialLinks } from '../lib/social-icons';
import { enhanceContent } from '../lib/reader';
import { resetReadingMotion } from '../lib/reading-motion';
import { closeMediaViewer } from '../lib/media-viewer';
import type { BackendComponents } from '@dontskb/api-client';
const root = document.querySelector<HTMLElement>('#preview-root')!;
const origins: string[] = JSON.parse(root.dataset.appOrigins!);
const nonce = location.hash.slice(1);
const urls: string[] = [];
let generation = 0;
const element = (tag: string, text?: string, className?: string) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};
if (validPreviewNonce(nonce) && parent !== window) {
  addEventListener('message', async event => {
    if (!acceptsPreviewMessage(event, parent, origins, nonce)) return;
    const currentGeneration = ++generation;
    closeMediaViewer();
    resetReadingMotion();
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
    const resourcePath = (role: string) => {
      const resource = snapshot.resources.find(value => value.role === role && value.key);
      return resource
        ? `/api/v1/publishing/previews/${encodeURIComponent(snapshot.id)}/media/${encodeURIComponent(resource.key!)}`
        : null;
    };
    const content = element('section', undefined, article ? 'reading-page' : 'home-sections');
    if (article) {
      content.append(
        element('div', '文章预览 · 尚未发布', 'eyebrow'),
        element('h1', article.title),
        element('p', article.summary, 'summary'),
      );
      if (resourcePath('cover') && media.has(resourcePath('cover')!)) {
        const image = document.createElement('img');
        image.src = media.get(resourcePath('cover')!)!;
        image.className = 'cover';
        content.append(image);
      }
      const prose = element('div', undefined, 'prose');
      prose.innerHTML = data.html;
      content.append(prose);
    } else if (site) {
      const hero = element('section', undefined, 'hero');
      if (resourcePath('avatar') && media.has(resourcePath('avatar')!)) {
        const image = document.createElement('img');
        image.src = media.get(resourcePath('avatar')!)!;
        image.className = 'avatar';
        hero.append(image);
      }
      hero.append(element('h1', site.name), element('p', site.tagline, 'tagline'), createSocialLinks(site.links));
      content.append(
        hero,
        element('h2', 'About'),
        element('p', site.role, 'role'),
        element('p', site.introduction, 'intro'),
      );
      const prose = element('div', undefined, 'prose');
      prose.innerHTML = data.html;
      content.append(prose);
    }
    for (const image of content.querySelectorAll('img')) {
      image.loading = 'eager';
      const path = image.getAttribute('src')!;
      if (path.startsWith('/api/v1/publishing/previews/')) {
        const url = media.get(path);
        if (url) image.src = url;
        else image.removeAttribute('src');
      }
    }
    for (const link of content.querySelectorAll('a')) link.addEventListener('click', event => event.preventDefault());
    root.append(content);
    await enhanceContent(root);
    if (currentGeneration !== generation) return;
    parent.postMessage({ type: 'blog-preview-rendered', nonce }, event.origin);
  });
  // 握手仅发送随机 nonce；接收私有内容时仍校验上面配置的来源列表。
  parent.postMessage({ type: 'blog-preview-ready', nonce }, '*');
}
addEventListener('pagehide', event => {
  if (!event.persisted) urls.forEach(url => URL.revokeObjectURL(url));
});
