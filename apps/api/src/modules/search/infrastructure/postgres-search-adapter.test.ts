import { describe, expect, it } from 'vitest';

import { selectSearchBlockPresentation } from './postgres-search-adapter';

describe('PostgresSearchAdapter result presentation', () => {
  it('selects the first matching serialized block after NFKC and case normalization', () => {
    expect(selectSearchBlockPresentation([
      { blockId: 'first-block', text: 'Unrelated introduction' },
      { blockId: 'matching-block', text: 'The ＡRCHITECTURE decision is here.' },
      { blockId: 'later-block', text: 'Architecture appears again.' },
    ], 'Fallback body', 'architecture')).toEqual({
      sourceBlockId: 'matching-block',
      snippet: 'The ＡRCHITECTURE decision is here.',
    });
  });

  it('limits a matching block snippet to at most 180 Unicode code points', () => {
    const prefix = '😀'.repeat(175);
    const presentation = selectSearchBlockPresentation([
      { blockId: 'long-block', text: `${prefix}needle${'x'.repeat(20)}` },
    ], 'Fallback body', 'needle');

    expect(presentation.sourceBlockId).toBe('long-block');
    expect([...presentation.snippet]).toHaveLength(180);
    expect(presentation.snippet).toContain('needle');
  });

  it('selects the first block containing every non-contiguous FTS query term', () => {
    expect(selectSearchBlockPresentation([
      { blockId: 'first-block', text: 'Architecture only' },
      { blockId: 'fts-block', text: 'Architecture uses durable indexing patterns.' },
    ], 'Architecture uses durable indexing patterns.', 'architecture patterns')).toEqual({
      sourceBlockId: 'fts-block',
      snippet: 'Architecture uses durable indexing patterns.',
    });
  });

  it('ignores malformed block JSON and returns a safe body fallback without a block id', () => {
    const malformedBlocks: unknown = [
      null,
      { blockId: 42, text: 'needle' },
      { blockId: 'unsafe', text: { nested: true } },
    ];

    expect(selectSearchBlockPresentation(
      malformedBlocks,
      `  ${'知识'.repeat(100)}  `,
      'needle',
    )).toEqual({
      sourceBlockId: null,
      snippet: '知识'.repeat(90),
    });
  });
});
