import { describe, expect, it } from 'vitest';
import {
  readAgentContent,
  projectAgentContexts,
  readAgentContext,
} from '../../../../../src/modules/agent/application/agent-content-view';
const document = {
  documentId: 'doc',
  revision: 4,
  content: {
    type: 'doc',
    content: [
      { type: 'paragraph', attrs: { blockId: 'p' }, content: [{ type: 'text', text: '长文内容'.repeat(10000) }] },
    ],
  },
};
describe('bounded model content views', () => {
  it('reads a huge single block completely through bounded text pages', () => {
    let cursor: string | undefined;
    let text = '';
    let pages = 0;
    do {
      const result = readAgentContent(document, { cursor });
      text += result.text;
      cursor = result.nextCursor ?? undefined;
      expect(JSON.stringify(result).length).toBeLessThan(25000);
      pages++;
    } while (cursor);
    expect(pages).toBeGreaterThan(1);
    expect(text).toContain('长文内容'.repeat(10000));
  });
  it('rejects a cursor reused against another revision, document or view', () => {
    const cursor = readAgentContent(document).nextCursor!;
    for (const source of [
      { ...document, revision: 5 },
      { ...document, documentId: 'other' },
    ])
      expect(() => readAgentContent(source, { cursor })).toThrow();
    expect(() => readAgentContent(document, { cursor, view: 'outline' })).toThrow();
  });
  it('never returns incomplete structured JSON for an oversized block', () => {
    expect(() => readAgentContent(document, { view: 'blocks', blockId: 'p' })).toThrow(/result_too_large/);
  });
  it('projects attached snapshots without editor JSON and explicitly marks truncation', () => {
    const result = projectAgentContexts([
      { kind: 'draft', documentId: 'doc', baseRevision: 4, content: document.content },
    ]);
    expect(JSON.stringify(result).length).toBeLessThan(25000);
    expect(result[0]?.truncated).toBe(true);
    expect(result[0]?.contextId).toBeTruthy();
    const next = readAgentContext(
      { kind: 'draft', documentId: 'doc', baseRevision: 4, content: document.content },
      { cursor: result[0]!.nextCursor! },
    );
    expect(result[0]!.text + next.text).toBe('长文内容'.repeat(6000));
    expect(JSON.stringify(result)).not.toContain('"attrs"');
  });
});

it('preserves markdown marks and frozen snapshot identity across pages', () => {
  const context = {
    kind: 'draft' as const,
    documentId: 'doc',
    baseRevision: 4,
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'p' },
          content: [{ type: 'text', text: '冻结内容'.repeat(5000), marks: [{ type: 'bold' }] }],
        },
      ],
    },
  };
  const first = readAgentContext(context);
  const second = readAgentContext(context, { cursor: first.nextCursor! });
  if (first.text === undefined || second.text === undefined) throw new Error('expected text content views');
  expect(first.text).toMatch(/^\*\*/);
  expect(second.contextId).toBe(first.contextId);
  expect(second.documentId).toBe('doc');
  expect(first.text + second.text).toContain('冻结内容'.repeat(5000));
  expect(() => readAgentContext({ ...context, baseRevision: 5 }, { cursor: first.nextCursor! })).toThrow(
    'revision_conflict',
  );
  const outline = readAgentContext(context, { view: 'outline' });
  if (outline.text === undefined) throw new Error('expected outline text view');
  expect(outline.text).toContain('[p paragraph]');
});
