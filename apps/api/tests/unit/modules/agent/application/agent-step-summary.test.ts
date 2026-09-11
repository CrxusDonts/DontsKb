import { expect, it } from 'vitest';
import {
  summarizeToolInput,
  summarizeToolResult,
} from '../../../../../src/modules/agent/application/agent-step-summary';
it('projects search and change arguments without copying full writes or authentication fields', () => {
  expect(summarizeToolInput({ query: '缓存', apiKey: 'private' })).toEqual({ query: '缓存' });
  expect(
    summarizeToolInput({
      documentId: 'd',
      baseRevision: 4,
      summary: 's',
      edits: [
        { type: 'replace', blockId: 'intro', markdown: 'x'.repeat(3000) },
        { type: 'replace_text', blockId: 'p2', find: '索引', replace: 'y'.repeat(500), replaceAll: true },
        { type: 'delete', blockIds: ['a', 'b', 'c'] },
      ],
    }),
  ).toEqual({
    documentId: 'd',
    baseRevision: 4,
    summary: 's',
    editCount: 3,
    editsTruncated: false,
    edits: [
      { type: 'replace', blockId: 'intro', markdownCharacters: 3000 },
      { type: 'replace_text', blockId: 'p2', find: '索引', replaceAll: true },
      { type: 'delete', blockIds: 3 },
    ],
  });
  const many = summarizeToolInput({
    edits: Array.from({ length: 12 }, (_, index) => ({ type: 'insert', afterBlockId: `b${index}` })),
  });
  expect(many).toMatchObject({ editCount: 12, editsTruncated: true });
  expect(many.edits).toHaveLength(8);
  expect(summarizeToolInput({ action: 'create', title: '新文章', markdown: 'z'.repeat(2000) })).toEqual({
    action: 'create',
    title: '新文章',
    markdownCharacters: 2000,
  });
  expect(
    summarizeToolInput({ url: 'https://user:pass@example.com/path?signature=private#secret', cursor: 'opaque' }),
  ).toEqual({ url: 'https://example.com/path', continuation: true });
});
it('bounds reading excerpts and result lists while retaining continuation information', () => {
  const summary = summarizeToolResult({
    title: '文章',
    text: 'x'.repeat(4000),
    nextCursor: 'opaque',
    items: Array.from({ length: 30 }, () => ({ title: 'Result', text: 'x'.repeat(1000), apiKey: 'private' })),
  });
  expect(summary.excerpt).toHaveLength(1200);
  expect(summary).toMatchObject({ truncated: true, hasMore: true, itemCount: 30, itemsTruncated: true });
  expect(summary.items).toHaveLength(5);
  expect(JSON.stringify(summary)).not.toContain('private');
  expect(summarizeToolResult({ text: 'sk-' + 'a'.repeat(32) })).toMatchObject({ excerpt: '[redacted]' });
});
