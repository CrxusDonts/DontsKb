import { describe, expect, it } from 'vitest';
import { socialIconForUrl } from '../src/lib/social-icons';

describe('social link icon detection', () => {
  it.each([
    ['https://github.com/CrxusDonts', 'github'],
    ['https://GITHUB.COM/CrxusDonts?tab=repositories', 'github'],
    ['https://gist.github.com/person', 'github'],
    ['https://gitlab.com/person', 'gitlab'],
    ['https://space.bilibili.com/123', 'bilibili'],
    ['https://b23.tv/example', 'bilibili'],
    ['https://www.zhihu.com/people/example', 'zhihu'],
    ['https://weibo.com/person', 'sinaweibo'],
    ['https://www.youtube.com/@person', 'youtube'],
    ['https://youtu.be/example', 'youtube'],
    ['https://x.com/person', 'x'],
    ['https://twitter.com/person', 'x'],
    ['https://t.me/person', 'telegram'],
    ['https://discord.gg/example', 'discord'],
    ['https://www.reddit.com/user/person', 'reddit'],
    ['https://www.facebook.com/person', 'facebook'],
    ['https://www.instagram.com/person', 'instagram'],
    ['https://mail.google.com/', 'email'],
    ['https://outlook.live.com/mail/', 'email'],
  ])('recognizes the actual URL host: %s', (url, name) => {
    expect(socialIconForUrl(url).name).toBe(name);
  });
  it.each([
    'https://github.com.evil.example/person',
    'https://fakegithub.com/person',
    'https://example.com/github.com?next=https://github.com',
    'https://github.com@evil.example/person',
    'https://user:secret@github.com/person',
    'javascript:alert(1)',
    'mailto:me@example.com',
    '/relative-link',
    'not a url',
    'https://my-own-site.example',
  ])('uses a generic icon for unknown, misleading or unsupported links: %s', url => {
    expect(socialIconForUrl(url).name).toBe('link');
  });
});

it('adds a social icon once without changing the existing label', async () => {
  const { enhanceSocialLinks } = await import('../src/lib/social-icons');
  const makeNode = () => ({
    attrs: {} as Record<string, string>,
    children: [] as unknown[],
    setAttribute(key: string, value: string) {
      this.attrs[key] = value;
    },
    append(child: unknown) {
      this.children.push(child);
    },
  });
  const originalDocument = globalThis.document;
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElementNS: makeNode } });
  const label = { textContent: 'GitHub' };
  const anchor = {
    href: 'https://github.com/example',
    children: [label] as unknown[],
    querySelector() {
      return this.children.find(child => (child as ReturnType<typeof makeNode>).attrs?.['data-social-icon']);
    },
    prepend(child: unknown) {
      this.children.unshift(child);
    },
  };
  const root = { querySelectorAll: () => [anchor] } as unknown as ParentNode;
  try {
    enhanceSocialLinks(root);
    enhanceSocialLinks(root);
    expect(anchor.children).toHaveLength(2);
    expect((anchor.children[0] as ReturnType<typeof makeNode>).attrs['data-social-icon']).toBe('github');
    expect(anchor.children[1]).toBe(label);
  } finally {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: originalDocument });
  }
});
