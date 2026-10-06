import { expect, it } from 'vitest';
import {
  automaticPostSlug,
  initialBlogMetadata,
  parseMetadataSuggestion,
  tagFromName,
} from '../../../../src/features/blog/blog-metadata';
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
it('prefills publishable metadata from a Chinese article without requiring URLs or allowing downloads', () => {
  const value = initialBlogMetadata('中文文章', {
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId: 'p' }, content: [{ type: 'text', text: '这是文章正文。' }] }],
  });
  expect(value).toMatchObject({
    title: '中文文章',
    summary: '这是文章正文。',
    tags: [],
    coverAssetId: null,
    downloadAssetIds: [],
  });
  expect(value.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  expect(value.slug).not.toContain(id.replaceAll('-', ''));
  const changed = automaticPostSlug('Better title', value.slug);
  expect(changed.split('-').at(-1)).toBe(value.slug.split('-').at(-1));
  expect(changed).toMatch(/^better-title-/);
  expect(value.slug).not.toBe(automaticPostSlug('中文文章'));
});
it('accepts structured AI suggestions and creates stable URLs for Chinese tags', () => {
  const value = parseMetadataSuggestion(
    '```json\n{"title":"公开标题","summary":"简短摘要","slug":"pi-agent","tags":["架构","AI","架构"]}\n```',
  );
  expect(value.tags).toEqual([tagFromName('架构'), tagFromName('AI')]);
  expect(value.tags[0]?.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  expect(() => parseMetadataSuggestion('{"title":"假的","summary":42,"tags":[]}')).toThrow();
});

it('keeps distinct mixed Chinese and symbol names distinct instead of dropping tags', () => {
  for (const [left, right] of [
    ['React 入门', 'React 进阶'],
    ['C++', 'C#'],
  ]) {
    expect(tagFromName(left!).slug).not.toBe(tagFromName(right!).slug);
  }
  expect(
    parseMetadataSuggestion('{"title":"标题","summary":"摘要","tags":["React 入门","React 进阶","C++","C#"]}').tags,
  ).toHaveLength(4);
});
