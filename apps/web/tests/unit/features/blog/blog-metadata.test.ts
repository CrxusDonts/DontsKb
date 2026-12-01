import { expect, it } from 'vitest';
import {
  automaticPostSlug,
  metadataSuggestionInput,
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
const validSuggestion = { title: '公开标题', summary: '简短摘要', slug: 'pi-agent', tags: ['架构', 'AI'] };
it('accepts structured AI suggestions and creates stable URLs for Chinese tags', () => {
  const value = parseMetadataSuggestion(validSuggestion);
  expect(value.tags).toEqual([tagFromName('架构'), tagFromName('AI')]);
  expect(value.tags[0]?.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
});

it('rejects suggestions outside the publishing response contract', () => {
  for (const value of [
    JSON.stringify(validSuggestion),
    { ...validSuggestion, summary: ' ' },
    { ...validSuggestion, slug: undefined },
    { ...validSuggestion, slug: 'a--b' },
    { ...validSuggestion, slug: 'a'.repeat(101) },
    { ...validSuggestion, title: 'a\u0000b' },
    { ...validSuggestion, tags: ['a', 'b', 'c', 'd', 'e', 'f'] },
    { ...validSuggestion, tags: ['重复', '重复'] },
    { ...validSuggestion, unexpected: 'other' },
  ])
    expect(() => parseMetadataSuggestion(value)).toThrow();
});
it('keeps distinct mixed Chinese and symbol names distinct instead of dropping tags', () => {
  for (const [left, right] of [
    ['React 入门', 'React 进阶'],
    ['C++', 'C#'],
  ]) {
    expect(tagFromName(left!).slug).not.toBe(tagFromName(right!).slug);
  }
  expect(
    parseMetadataSuggestion({ ...validSuggestion, tags: ['React 入门', 'React 进阶', 'C++', 'C#'] }).tags,
  ).toHaveLength(4);
});

it('samples readable text from the beginning, middle and end of long documents without splitting surrogate pairs', () => {
  const source = '开'.repeat(4999) + '🪴' + '中'.repeat(10000) + '🪴' + '尾'.repeat(4999);
  const content = {
    type: 'doc' as const,
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: 'private-id' },
        content: [
          { type: 'text', text: source, marks: [{ type: 'link', attrs: { href: 'https://private.example/token' } }] },
        ],
      },
    ],
  };
  const { input, excerpted } = metadataSuggestionInput('标'.repeat(199) + '🪴', content);
  expect(excerpted).toBe(true);
  expect(input.title).toBe('标'.repeat(199));
  expect(input.text.split('\n[…]\n')).toEqual(['开'.repeat(4999), '中'.repeat(5000), '尾'.repeat(4999)]);
  expect(input.text).not.toContain('private');
});

it('includes only visible link labels, line breaks and block text in suggestions', () => {
  const { input } = metadataSuggestionInput('笔记', {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: 'internal' },
        content: [
          { type: 'text', text: '见' },
          { type: 'internalLink', attrs: { targetDocumentId: id, targetBlockId: null, label: '目录' } },
          { type: 'hardBreak' },
          { type: 'text', text: '下文' },
        ],
      },
    ],
  });
  expect(input.text).toBe('见目录\n下文');
});
