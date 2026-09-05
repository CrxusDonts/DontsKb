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

  it('requires complete FTS lexemes instead of matching query terms inside larger words', () => {
    expect(selectSearchBlockPresentation([
      { blockId: 'substring-lookalikes', text: 'Education dogma contains only misleading substrings.' },
      { blockId: 'fts-block', text: 'A cat naps while the dog keeps watch.' },
    ], 'Education dogma contains only misleading substrings.\nA cat naps while the dog keeps watch.', 'cat dog')).toEqual({
      sourceBlockId: 'fts-block',
      snippet: 'A cat naps while the dog keeps watch.',
    });
  });

  it('selects the block containing a fuzzy typo match', () => {
    expect(selectSearchBlockPresentation([
      { blockId: 'unrelated', text: 'Release planning notes.' },
      { blockId: 'fuzzy-block', text: 'The architecture decision is documented here.' },
    ], 'Release planning notes.\nThe architecture decision is documented here.', 'archtecture')).toEqual({
      sourceBlockId: 'fuzzy-block',
      snippet: 'The architecture decision is documented here.',
    });
  });

  it('centers a fuzzy-match snippet on the closest token within 180 code points', () => {
    const text = `${'😀'.repeat(220)} architecture ${'x'.repeat(80)}`;
    const presentation = selectSearchBlockPresentation([
      { blockId: 'long-fuzzy-block', text },
    ], text, 'archtecture');

    expect(presentation.sourceBlockId).toBe('long-fuzzy-block');
    expect(presentation.snippet).toContain('architecture');
    expect([...presentation.snippet]).toHaveLength(180);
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
