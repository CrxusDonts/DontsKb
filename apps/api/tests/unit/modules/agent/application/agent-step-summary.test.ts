import { expect, it } from 'vitest';
import { summarizeToolInput, summarizeToolResult } from '../../../../../src/modules/agent/application/agent-step-summary';
it('projects search and change arguments without copying full writes or authentication fields', () => {
 expect(summarizeToolInput({ query: '缓存', apiKey: 'private', requestJson: JSON.stringify({ baseRevision: 4, operations: [{ content: 'large private body' }] }) })).toEqual({ query: '缓存', baseRevision: 4, operationCount: 1 });
 expect(summarizeToolInput({ url: 'https://user:pass@example.com/path?signature=private#secret', cursor: 'opaque' })).toEqual({ url: 'https://example.com/path', continuation: true });
});
it('bounds reading excerpts and result lists while retaining continuation information', () => {
 const summary = summarizeToolResult({ title: '文章', text: 'x'.repeat(4000), nextCursor: 'opaque', items: Array.from({ length: 30 }, () => ({ title: 'Result', text: 'x'.repeat(1000), apiKey: 'private' })) });
 expect(summary.excerpt).toHaveLength(1200);
 expect(summary).toMatchObject({ truncated: true, hasMore: true, itemCount: 30, itemsTruncated: true });
 expect(summary.items).toHaveLength(5);
 expect(JSON.stringify(summary)).not.toContain('private');
 expect(summarizeToolResult({ text: 'sk-' + 'a'.repeat(32) })).toMatchObject({ excerpt: '[redacted]' });
});
