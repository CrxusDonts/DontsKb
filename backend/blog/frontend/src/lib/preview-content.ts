import type { CopyCode } from './code-block';
import { closeMediaViewer } from './media-viewer';
import { enhanceContent } from './reader';
import { jumpToHeading, resetReadingMotion } from './reading-motion';
import { createSocialLinks } from './social-icons';

type PreviewHeading = { anchor: string; title: string; level: number };
type PreviewDownload = { filename: string; size: number };
type PreviewPostRow = { title: string; publishedAt: string; pinned: boolean };

const homeDate = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: '2-digit',
  year: 'numeric',
});

export type PreviewContent =
  | {
      kind: 'post';
      title: string;
      summary: string;
      cover?: string | undefined;
      tags?: string[];
      readingMinutes?: number;
      headings?: PreviewHeading[];
      downloads?: PreviewDownload[];
      siteName?: string;
      firstPublishedAt?: string;
    }
  | {
      kind: 'site';
      name: string;
      tagline: string;
      role: string;
      introduction: string;
      links: { label: string; url: string }[];
      avatar?: string | undefined;
      homepage?: PreviewPostRow[];
    };

const element = (tag: string, text?: string, className?: string) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};

function previewImage(source: string, className: string, alt = '') {
  const image = document.createElement('img');
  image.src = source;
  image.className = className;
  image.alt = alt;
  return image;
}

function articleDate(date: string, label: string) {
  const time = document.createElement('time');
  time.dateTime = date;
  time.textContent = label;
  return time;
}

function recentPosts(posts: PreviewPostRow[]) {
  const section = element('section', undefined, 'home-section');
  const list = element('div', undefined, 'post-list');
  for (const post of posts) {
    const row = element('div', undefined, 'post-row');
    const title = element('span', undefined, 'post-title');
    if (post.pinned) title.append(element('small', '置顶', 'pin'));
    title.append(post.title);
    const date = articleDate(post.publishedAt, homeDate.format(new Date(post.publishedAt)));
    row.append(date, title);
    list.append(row);
  }
  if (!posts.length) list.append(element('p', '还没有发布文章。新的文字，会在这里慢慢积累。', 'empty'));
  section.append(element('h2', 'Posts'), list);
  return section;
}

function sitePreview(data: Extract<PreviewContent, { kind: 'site' }>, prose: HTMLElement) {
  const hero = element('section', undefined, 'hero');
  const avatar = data.avatar
    ? previewImage(data.avatar, 'avatar', data.name)
    : element('div', Array.from(data.name)[0], 'avatar avatar-letter');
  if (!data.avatar) avatar.setAttribute('aria-hidden', 'true');
  const socials = createSocialLinks(data.links);
  hero.append(avatar, element('h1', data.name), element('p', data.tagline, 'tagline'), socials);
  const sections = element('div', undefined, 'home-sections');
  const about = element('section', undefined, 'home-section');
  const aboutBody = element('div');
  aboutBody.append(element('p', data.role, 'role'), element('p', data.introduction, 'intro'));
  if (prose.childNodes.length) aboutBody.append(prose);
  about.append(element('h2', 'About'), aboutBody);
  sections.append(about);
  if (data.homepage) sections.append(recentPosts(data.homepage));
  return [hero, sections];
}

function postPreview(data: Extract<PreviewContent, { kind: 'post' }>, prose: HTMLElement) {
  const layout = element('div', undefined, 'article-layout');
  const article = element('article');
  const header = element('header', undefined, 'article-header');
  const byline = element('div', undefined, 'eyebrow');
  const publicDate = data.firstPublishedAt?.slice(0, 10);
  if (data.firstPublishedAt && publicDate) {
    byline.append(articleDate(data.firstPublishedAt, publicDate));
    if (data.readingMinutes) byline.append(element('span', '·'));
  }
  if (data.readingMinutes || !publicDate) {
    byline.append(element('span', data.readingMinutes ? `${data.readingMinutes} 分钟阅读` : '文章预览'));
  }
  header.append(
    byline,
    element('h1', data.title),
  );
  if (data.summary) header.append(element('p', data.summary, 'summary'));
  const tags = element('div', undefined, 'tag-list');
  tags.append(...(data.tags ?? []).map(tag => element('span', `#${tag}`)));
  header.append(tags);
  article.append(header);
  if (data.cover) article.append(previewImage(data.cover, 'cover'));
  article.append(prose);
  if (data.downloads?.length) {
    const downloads = element('section', undefined, 'article-downloads');
    const list = element('ul');
    for (const file of data.downloads) {
      const entry = element('li');
      entry.append(element('span', file.filename), element('span', ` · ${file.size} 字节`));
      list.append(entry);
    }
    downloads.append(element('h2', '下载附件'), list);
    article.append(downloads);
  }
  if (publicDate) article.append(element('div', `写于 ${publicDate}`, 'article-end'));
  layout.append(article);
  const targets = new Map(
    [...prose.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]')].map(heading => [
      heading.id,
      heading,
    ]),
  );
  const toc = element('aside', undefined, 'toc');
  const details = document.createElement('details');
  details.open = true;
  const nav = element('nav');
  nav.setAttribute('aria-label', '文章目录');
  for (const heading of data.headings ?? []) {
    const target = targets.get(heading.anchor);
    if (!target) continue;
    const link = document.createElement('a');
    link.href = `#${encodeURIComponent(heading.anchor)}`;
    link.textContent = heading.title;
    if (heading.level > 2) link.className = 'nested';
    link.addEventListener('click', event => {
      event.preventDefault();
      jumpToHeading(target);
    });
    nav.append(link);
  }
  if (nav.childElementCount) {
    details.append(element('summary', '此页目录'), nav);
    toc.append(details);
    layout.append(toc);
  }
  return layout;
}

export function initializePreviewNavigation() {
  const main = document.querySelector<HTMLElement>('main#main');
  if (main) main.tabIndex = -1;
  document.addEventListener('click', event => {
    const link = event.target instanceof Element && event.target.closest('a[href]');
    if (!link) return;
    event.preventDefault();
    if (main && link.matches('a.skip[href="#main"]')) {
      main.focus({ preventScroll: true });
      main.scrollIntoView({ block: 'start' });
    }
  });
}

export async function renderPreviewContent(
  root: HTMLElement,
  data: PreviewContent,
  html: string,
  resolveImage: (source: string) => string | undefined,
  copyCode?: CopyCode,
) {
  closeMediaViewer();
  resetReadingMotion();
  const fragment = document.createElement('template');
  fragment.innerHTML = html;
  for (const image of fragment.content.querySelectorAll('img')) {
    image.loading = 'eager';
    const source = image.getAttribute('src');
    const resolved = source ? resolveImage(source) : undefined;
    if (resolved) image.setAttribute('src', resolved);
    else image.removeAttribute('src');
  }
  const prose = element('div', undefined, 'prose');
  prose.append(fragment.content);
  const brand = document.querySelector('.site-header .brand');
  if (brand) brand.textContent = data.kind === 'site' ? data.name : (data.siteName ?? '博客预览');
  if (data.kind === 'post') root.replaceChildren(postPreview(data, prose));
  else root.replaceChildren(...sitePreview(data, prose));
  await enhanceContent(root, copyCode);
}
