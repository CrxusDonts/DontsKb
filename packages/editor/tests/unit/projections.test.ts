import { describe, expect, it } from 'vitest';

import type { EditorDocument } from '../../src/content-schema';
import { extractInternalDocumentLinks, extractSearchBlocks } from '../../src/projections';

const targetDocumentId = '00000000-0000-4000-8000-0000000000ab';

const linkedDocument = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      attrs: { blockId: 'source-block' },
      content: [
        { type: 'text', text: 'See ' },
        { type: 'internalLink', attrs: { targetDocumentId, targetBlockId: null, label: 'Architecture' } },
        { type: 'internalLink', attrs: { targetDocumentId, targetBlockId: null, label: 'Architecture duplicate' } },
      ],
    },
  ],
} satisfies EditorDocument;

describe('editor document projections', () => {
  it('deduplicates links by target document, source block, and target block', () => {
    expect(extractInternalDocumentLinks(linkedDocument)).toEqual([
      {
        targetDocumentId,
        targetBlockId: null,
        sourceBlockId: 'source-block',
      },
    ]);
  });

  it('assigns a nested list link to its nearest textblock', () => {
    const nested = {
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          attrs: { blockId: 'list-block' },
          content: [
            {
              type: 'listItem',
              attrs: { blockId: 'item-block' },
              content: [
                {
                  type: 'paragraph',
                  attrs: { blockId: 'nested-paragraph' },
                  content: [
                    {
                      type: 'internalLink',
                      attrs: { targetDocumentId, targetBlockId: 'target-block', label: 'Architecture' },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    } satisfies EditorDocument;

    expect(extractInternalDocumentLinks(nested)).toEqual([
      {
        targetDocumentId,
        targetBlockId: 'target-block',
        sourceBlockId: 'nested-paragraph',
      },
    ]);
  });

  it('preserves identity for text-bearing addressable textblocks and includes internal-link labels', () => {
    expect(extractSearchBlocks(linkedDocument)).toEqual([
      {
        blockId: 'source-block',
        text: 'See ArchitectureArchitecture duplicate',
      },
    ]);
  });

  it('preserves hard breaks in search text', () => {
    const document = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'broken-line' },
          content: [{ type: 'text', text: 'foo' }, { type: 'hardBreak' }, { type: 'text', text: 'bar' }],
        },
      ],
    } satisfies EditorDocument;

    expect(extractSearchBlocks(document)).toEqual([
      {
        blockId: 'broken-line',
        text: 'foo\nbar',
      },
    ]);
  });

  it('does not duplicate list-container snippets or emit empty textblocks', () => {
    const document = {
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          attrs: { blockId: 'list-block' },
          content: [
            {
              type: 'listItem',
              attrs: { blockId: 'item-block' },
              content: [
                {
                  type: 'paragraph',
                  attrs: { blockId: 'paragraph-block' },
                  content: [{ type: 'text', text: 'Nested text' }],
                },
              ],
            },
          ],
        },
        {
          type: 'heading',
          attrs: { blockId: 'empty-heading', level: 2 },
        },
      ],
    } satisfies EditorDocument;

    expect(extractSearchBlocks(document)).toEqual([
      {
        blockId: 'paragraph-block',
        text: 'Nested text',
      },
    ]);
  });

  it('projects callout content from the nested addressable text block without duplicating the container', () => {
    const document = {
      type: 'doc',
      content: [
        {
          type: 'callout',
          attrs: { blockId: 'callout-block', kind: 'warning' },
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: 'callout-paragraph' },
              content: [{ type: 'text', text: 'Read this', marks: [{ type: 'highlight' }] }],
            },
          ],
        },
      ],
    } satisfies EditorDocument;

    expect(extractSearchBlocks(document)).toEqual([{ blockId: 'callout-paragraph', text: 'Read this' }]);
  });
});

describe('ordinary internal hyperlinks', () => {
  const origin = 'https://kb.example.com';
  const document = (hrefs: string[]): EditorDocument => ({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: 'linked-paragraph' },
        content: hrefs.map(href => ({ type: 'text', text: 'Link', marks: [{ type: 'link', attrs: { href } }] })),
      },
    ],
  });

  it('indexes same-origin and relative links, preserves block targets, and deduplicates formatted text', () => {
    const content = document([
      `${origin}/documents/${targetDocumentId}`,
      `/documents/${targetDocumentId}`,
      `${origin}/documents/${targetDocumentId}?block=section%20two`,
    ]);
    const before = structuredClone(content);
    expect(extractInternalDocumentLinks(content, { appOrigin: origin })).toEqual([
      { targetDocumentId, targetBlockId: null, sourceBlockId: 'linked-paragraph' },
      { targetDocumentId, targetBlockId: 'section two', sourceBlockId: 'linked-paragraph' },
    ]);
    expect(content).toEqual(before);
  });

  it('rejects other origins, credentials, malformed IDs and non-document routes', () => {
    expect(
      extractInternalDocumentLinks(
        document([
          `https://other.example.com/documents/${targetDocumentId}`,
          `https://kb.example.com.evil.test/documents/${targetDocumentId}`,
          `https://user@kb.example.com/documents/${targetDocumentId}`,
          `${origin}/documents/not-a-uuid`,
          `${origin}/captures/${targetDocumentId}`,
          `javascript:alert(1)`,
        ]),
        { appOrigin: origin },
      ),
    ).toEqual([]);
    expect(extractInternalDocumentLinks(document([`${origin}/documents/${targetDocumentId}`]))).toEqual([]);
  });

  it('normalizes UUID case and merges ordinary and structured links in the same paragraph', () => {
    const content: EditorDocument = structuredClone(linkedDocument);
    content.content![0]!.content!.push({
      type: 'internalLink',
      attrs: { targetDocumentId: targetDocumentId.toUpperCase(), targetBlockId: null, label: 'uppercase ID' },
    });
    content.content![0]!.content!.push({
      type: 'text',
      text: 'ordinary',
      marks: [{ type: 'link', attrs: { href: `/documents/${targetDocumentId}` } }],
    });
    expect(extractInternalDocumentLinks(document([`/documents/${targetDocumentId}`]))).toEqual([
      { targetDocumentId, targetBlockId: null, sourceBlockId: 'linked-paragraph' },
    ]);
    expect(extractInternalDocumentLinks(content)).toHaveLength(1);
  });
});
