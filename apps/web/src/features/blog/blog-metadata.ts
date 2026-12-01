import { type EditorDocument, extractPlainText, extractSearchBlocks } from '@dontskb/editor';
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
function sliceText(text: string, start: number, end: number) {
  if (start > 0 && /[\uDC00-\uDFFF]/.test(text.charAt(start))) start++;
  if (end < text.length && /[\uD800-\uDBFF]/.test(text.charAt(end - 1))) end--;
  return text.slice(start, end);
}

export function metadataSuggestionInput(title: string, content: EditorDocument) {
  const text = extractSearchBlocks(content)
    .map(block => block.text)
    .join('\n')
    .trim();
  const excerpted = text.length > 16000;
  const middle = Math.floor((text.length - 5000) / 2);
  const excerpt = excerpted
    ? [
        sliceText(text, 0, 5000),
        sliceText(text, middle, middle + 5000),
        sliceText(text, text.length - 5000, text.length),
      ].join('\n[…]\n')
    : text;
  return { input: { title: sliceText(title.trim(), 0, 200), text: excerpt }, excerpted };
}

export type MetadataSuggestion = Pick<BlogMetadata, 'title' | 'summary' | 'tags'> & { slug: string };
function validSuggestionText(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' &&
    value.length <= max &&
    Boolean(value.trim()) &&
    !value.includes('\0') &&
    !/\p{Surrogate}/u.test(value)
  );
}

export function parseMetadataSuggestion(value: unknown): MetadataSuggestion {
  if (
    !value ||
    typeof value !== 'object' ||
    Object.keys(value).length !== 4 ||
    !('title' in value) ||
    !validSuggestionText(value.title, 200) ||
    !('summary' in value) ||
    !validSuggestionText(value.summary, 1000) ||
    !('slug' in value) ||
    typeof value.slug !== 'string' ||
    value.slug.length > 100 ||
    value.slug !== value.slug.trim() ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.slug) ||
    !('tags' in value) ||
    !Array.isArray(value.tags) ||
    value.tags.length > 5 ||
    !value.tags.every(name => validSuggestionText(name, 50)) ||
    new Set(value.tags.map(name => name.trim())).size !== value.tags.length
  )
    throw new Error('AI 返回的发布信息不完整，请重新整理。');

  return {
    title: value.title.trim(),
    summary: value.summary.trim(),
    slug: value.slug,
    tags: value.tags.map(tagFromName),
  };
}
