import { describe, expect, it } from 'vitest';

import {
  redactSearchUrls,
  selectSearchBlockPresentation,
} from '../../../../../src/modules/search/infrastructure/postgres-search-adapter';

describe('PostgresSearchAdapter result presentation', () => {
  it('selects the first matching serialized block after NFKC and case normalization', () => {
    expect(
      selectSearchBlockPresentation(
        [
          { blockId: 'first-block', text: 'Unrelated introduction' },
          { blockId: 'matching-block', text: 'The ＡRCHITECTURE decision is here.' },
          { blockId: 'later-block', text: 'Architecture appears again.' },
        ],
        'Fallback body',
        'architecture',
      ),
    ).toEqual({
      sourceBlockId: 'matching-block',
      snippet: 'The ＡRCHITECTURE decision is here.',
    });
  });

  it('limits a matching block snippet to at most 180 Unicode code points', () => {
    const prefix = '😀'.repeat(175);
    const presentation = selectSearchBlockPresentation(
      [{ blockId: 'long-block', text: `${prefix}needle${'x'.repeat(20)}` }],
      'Fallback body',
      'needle',
    );

    expect(presentation.sourceBlockId).toBe('long-block');
    expect([...presentation.snippet]).toHaveLength(180);
    expect(presentation.snippet).toContain('needle');
  });

  it('selects the first block containing every non-contiguous FTS query term', () => {
    expect(
      selectSearchBlockPresentation(
        [
          { blockId: 'first-block', text: 'Release planning only' },
          { blockId: 'fts-block', text: 'Architecture uses durable indexing patterns.' },
        ],
        'Architecture uses durable indexing patterns.',
        'architecture patterns',
      ),
    ).toEqual({
      sourceBlockId: 'fts-block',
      snippet: 'Architecture uses durable indexing patterns.',
    });
  });

  it('requires complete FTS lexemes instead of matching query terms inside larger words', () => {
    expect(
      selectSearchBlockPresentation(
        [
          { blockId: 'substring-lookalikes', text: 'Education dogma seabird shellfish.' },
          { blockId: 'fts-block', text: 'A cat met a dog near a bird and a fish.' },
        ],
        'Education dogma seabird shellfish.\nA cat met a dog near a bird and a fish.',
        'cat dog bird fish',
      ),
    ).toEqual({
      sourceBlockId: 'fts-block',
      snippet: 'A cat met a dog near a bird and a fish.',
    });
  });

  it('selects the block containing a fuzzy typo match', () => {
    expect(
      selectSearchBlockPresentation(
        [
          { blockId: 'unrelated', text: 'Release planning notes.' },
          { blockId: 'fuzzy-block', text: 'The architecture decision is documented here.' },
        ],
        'Release planning notes.\nThe architecture decision is documented here.',
        'archtecture',
      ),
    ).toEqual({
      sourceBlockId: 'fuzzy-block',
      snippet: 'The architecture decision is documented here.',
    });
  });

  it('centers a fuzzy-match snippet on the matching extent inside a long token', () => {
    const text = `${'x'.repeat(220)}architecture${'y'.repeat(80)}`;
    const presentation = selectSearchBlockPresentation([{ blockId: 'long-fuzzy-block', text }], text, 'archtecture');

    expect(presentation.sourceBlockId).toBe('long-fuzzy-block');
    expect(presentation.snippet).toContain('architecture');
    expect([...presentation.snippet]).toHaveLength(180);
  });

  it('matches the best continuous trigram extent inside a word and anchors the snippet there', () => {
    const text = `${'😀'.repeat(220)} arxchitecture ${'x'.repeat(80)}`;
    const presentation = selectSearchBlockPresentation([{ blockId: 'continuous-extent-block', text }], text, 'arch');

    expect(presentation.sourceBlockId).toBe('continuous-extent-block');
    expect(presentation.snippet).toContain('arxchitecture');
    expect([...presentation.snippet]).toHaveLength(180);
  });

  it('keeps the first serialized block when it is an FTS match and a later block is exact', () => {
    expect(
      selectSearchBlockPresentation(
        [
          { blockId: 'first-fts-block', text: 'Architecture uses durable indexing patterns.' },
          { blockId: 'later-exact-block', text: 'Architecture patterns' },
        ],
        'Architecture uses durable indexing patterns.\nArchitecture patterns',
        'architecture patterns',
      ),
    ).toEqual({
      sourceBlockId: 'first-fts-block',
      snippet: 'Architecture uses durable indexing patterns.',
    });
  });

  it('ignores malformed block JSON and returns a safe body fallback without a block id', () => {
    const malformedBlocks: unknown = [
      null,
      { blockId: 42, text: 'needle' },
      { blockId: 'unsafe', text: { nested: true } },
    ];

    expect(selectSearchBlockPresentation(malformedBlocks, `  ${'知识'.repeat(100)}  `, 'needle')).toEqual({
      sourceBlockId: null,
      snippet: '知识'.repeat(90),
    });
  });
});

it('redacts secrets from URLs embedded in capture text without changing surrounding text', () => {
  expect(
    redactSearchUrls(
      '记录 https://user:pass@example.test/path?token=secret#fragment 和 https://other.test/a?q=private',
    ),
  ).toBe('记录 https://example.test/path 和 https://other.test/a');
});

it.each([
  "https://example.test/article?token='secret'#private",
  'https://example.test/article?token="secret"#private',
  'https://example.test/article?token=<secret>#private',
  "https://example.test/article#token='secret'",
  'https://example.test/article#token="secret"',
  'https://example.test/article#token=<secret>',
  'HTTPS://user:"secret"@example.test/article?token=<secret>#private',
])('redacts the entire WHATWG URL candidate including quote/angle characters: %s', source => {
  expect(new URL(source).hostname).toBe('example.test');
  expect(redactSearchUrls(`记录 ${source} 结束`)).toBe('记录 https://example.test/article 结束');
});

it.each([
  'https:example.test/article?token=secret#private',
  'HTTPS:/example.test/article?token=secret#private',
  String.raw`https:\\example.test\article?token=secret#private`,
  'HTTPS://example.test/article?token=secret#private',
])('redacts HTTP(S) forms accepted by WHATWG URL: %s', source => {
  expect(new URL(source).hostname).toBe('example.test');
  expect(redactSearchUrls(`记录 ${source} 结束`)).toBe('记录 https://example.test/article 结束');
});
