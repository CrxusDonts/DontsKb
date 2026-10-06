import { type EditorDocument, extractPlainText } from '@dontskb/editor';
import type { BlogMetadata } from './blog-api';

function slugWords(value: string) {
  return value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
/** Public addresses use their own identifier and never expose a knowledge document ID. */
export function automaticPostSlug(title: string, existingSlug?: string) {
  const suffix = existingSlug?.match(/-([a-f0-9]{32})$/)?.[1] ?? crypto.randomUUID().replaceAll('-', '');
  return `${slugWords(title).slice(0, 60).replace(/-+$/g, '') || 'article'}-${suffix}`;
}
export function tagFromName(value: string): BlogMetadata['tags'][number] {
  const name = value.trim().slice(0, 50);
  let hash = 2166136261;
  for (const char of name.normalize('NFKC').toLowerCase()) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  const words = slugWords(name);
  const losesMeaning = /[^a-z0-9\s-]/i.test(name.normalize('NFKD').replace(/\p{M}/gu, ''));
  return {
    name,
    slug:
      losesMeaning || !words
        ? `${words.slice(0, 90).replace(/-+$/g, '') || 'tag'}-${(hash >>> 0).toString(16)}`
        : words.slice(0, 100).replace(/-+$/g, ''),
  };
}
export function initialBlogMetadata(title: string, content: EditorDocument): BlogMetadata {
  return {
    title: title.trim().slice(0, 200),
    slug: automaticPostSlug(title),
    summary: extractPlainText(content).replace(/\s+/g, ' ').trim().slice(0, 180),
    tags: [],
    pinned: false,
    coverAssetId: null,
    downloadAssetIds: [],
  };
}
export type MetadataSuggestion = Pick<BlogMetadata, 'title' | 'summary' | 'tags'> & { slug: string };
export function parseMetadataSuggestion(text: string): MetadataSuggestion {
  const fail = () => new Error('AI 返回的发布信息不完整，请重新整理。现有内容已保留。');
  if (text.length > 16000) throw fail();
  let value: unknown;
  try {
    value = JSON.parse(
      text
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, ''),
    );
  } catch {
    throw fail();
  }
  if (
    !value ||
    typeof value !== 'object' ||
    !('title' in value) ||
    typeof value.title !== 'string' ||
    !value.title.trim() ||
    value.title.length > 200 ||
    !('summary' in value) ||
    typeof value.summary !== 'string' ||
    value.summary.length > 1000 ||
    !('tags' in value) ||
    !Array.isArray(value.tags) ||
    value.tags.length > 20 ||
    value.tags.some(name => typeof name !== 'string' || !name.trim() || name.length > 50)
  )
    throw fail();
  const tags = [
    ...new Map(
      value.tags.map(name => {
        const tag = tagFromName(name);
        return [tag.slug, tag] as const;
      }),
    ).values(),
  ];
  return {
    title: value.title.trim(),
    summary: value.summary.trim(),
    tags,
    slug: 'slug' in value && typeof value.slug === 'string' ? slugWords(value.slug).slice(0, 60) : '',
  };
}
