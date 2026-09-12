import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';

import {
  createEmptyDocument,
  extractPlainText,
  parseEditorDocument,
  type EditorDocument,
} from '../../src/content-schema';
import { parseVersionedDocument } from '../../src/content-version';
import { createEditorExtensions } from '../../src/tiptap/create-editor-extensions';

const targetDocumentId = '00000000-0000-4000-8000-000000000002';

const linkedDocument = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      attrs: { blockId: 'source-block' },
      content: [
        { type: 'text', text: 'See ' },
        {
          type: 'internalLink',
          attrs: {
            targetDocumentId,
            targetBlockId: null,
            label: 'Architecture',
          },
        },
      ],
    },
  ],
} satisfies EditorDocument;

const representativePhaseOneDocument = {
  type: 'doc',
  content: [
    {
      type: 'heading',
      attrs: { blockId: 'heading-1', level: 2 },
      content: [{ type: 'text', text: 'Editor contract', marks: [{ type: 'bold' }] }],
    },
    {
      type: 'paragraph',
      attrs: { blockId: 'paragraph-1' },
      content: [
        { type: 'text', text: 'Read ', marks: [{ type: 'italic' }] },
        { type: 'text', text: 'the notes', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] },
        { type: 'hardBreak' },
        { type: 'text', text: 'carefully', marks: [{ type: 'strike' }] },
      ],
    },
    {
      type: 'bulletList',
      attrs: { blockId: 'bullet-list-1' },
      content: [
        {
          type: 'listItem',
          attrs: { blockId: 'list-item-1' },
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: 'paragraph-2' },
              content: [{ type: 'text', text: 'Nested list item' }],
            },
            {
              type: 'orderedList',
              attrs: { blockId: 'ordered-list-1', start: 1 },
              content: [
                {
                  type: 'listItem',
                  attrs: { blockId: 'list-item-2' },
                  content: [
                    {
                      type: 'paragraph',
                      attrs: { blockId: 'paragraph-3' },
                      content: [{ type: 'text', text: 'Deep item' }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      type: 'taskList',
      attrs: { blockId: 'task-list-1' },
      content: [
        {
          type: 'taskItem',
          attrs: { blockId: 'task-item-1', checked: true },
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: 'paragraph-4' },
              content: [{ type: 'text', text: 'Checked', marks: [{ type: 'code' }] }],
            },
          ],
        },
      ],
    },
    {
      type: 'blockquote',
      attrs: { blockId: 'blockquote-1' },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'paragraph-5' },
          content: [{ type: 'text', text: 'Quoted' }],
        },
      ],
    },
    {
      type: 'codeBlock',
      attrs: { blockId: 'code-block-1', language: 'typescript' },
      content: [{ type: 'text', text: 'const ready = true;' }],
    },
    { type: 'horizontalRule', attrs: { blockId: 'divider-1' } },
  ],
} as const;

describe('editor document contract', () => {
  it('creates a valid paragraph with a stable block id', () => {
    const document = createEmptyDocument('block-1');
    expect(document).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { blockId: 'block-1' } }],
    });
    expect(parseEditorDocument(document)).toEqual(document);
  });

  it('extracts readable text without editor structure', () => {
    const document = parseEditorDocument({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { blockId: 'h1', level: 1 }, content: [{ type: 'text', text: 'Roadmap' }] },
        { type: 'paragraph', attrs: { blockId: 'p1' }, content: [{ type: 'text', text: 'Build the editor' }] },
      ],
    });
    expect(extractPlainText(document)).toBe('Roadmap\nBuild the editor');
  });

  it('round-trips a canonical internal link through the actual editor schema', () => {
    expect(parseEditorDocument(linkedDocument)).toEqual(linkedDocument);
  });

  it.each([
    {
      name: 'a missing target document id',
      attrs: { targetBlockId: null, label: 'Architecture' },
    },
    {
      name: 'an invalid target document id',
      attrs: { targetDocumentId: 'not-a-uuid', targetBlockId: null, label: 'Architecture' },
    },
    {
      name: 'a blank label',
      attrs: { targetDocumentId, targetBlockId: null, label: '   ' },
    },
    {
      name: 'an invalid target block id',
      attrs: { targetDocumentId, targetBlockId: 42, label: 'Architecture' },
    },
    {
      name: 'an unknown attribute',
      attrs: { targetDocumentId, targetBlockId: null, label: 'Architecture', unexpected: true },
    },
  ])('rejects an internal link with $name', ({ attrs }) => {
    expect(() =>
      parseEditorDocument({
        ...linkedDocument,
        content: [
          {
            ...linkedDocument.content[0],
            content: [{ type: 'internalLink', attrs }],
          },
        ],
      }),
    ).toThrow(/Invalid editor document/);
  });

  it('rejects inline children on an internal-link atom', () => {
    expect(() =>
      parseEditorDocument({
        ...linkedDocument,
        content: [
          {
            ...linkedDocument.content[0],
            content: [
              {
                type: 'internalLink',
                attrs: { targetDocumentId, targetBlockId: null, label: 'Architecture' },
                content: [{ type: 'text', text: 'not allowed' }],
              },
            ],
          },
        ],
      }),
    ).toThrow(/Invalid editor document/);
  });

  it('rejects an addressable block without blockId', () => {
    expect(() => parseEditorDocument({ type: 'doc', content: [{ type: 'paragraph' }] })).toThrow();
  });

  it('rejects a nested list item without blockId', () => {
    expect(() =>
      parseEditorDocument({
        type: 'doc',
        content: [
          {
            type: 'bulletList',
            attrs: { blockId: 'list-1' },
            content: [
              {
                type: 'listItem',
                content: [{ type: 'paragraph', attrs: { blockId: 'paragraph-1' } }],
              },
            ],
          },
        ],
      }),
    ).toThrow(/blockId/);
  });

  it('rejects duplicate blockIds anywhere in the document', () => {
    expect(() =>
      parseEditorDocument({
        type: 'doc',
        content: [
          { type: 'paragraph', attrs: { blockId: 'same-block' } },
          {
            type: 'blockquote',
            attrs: { blockId: 'quote-1' },
            content: [
              {
                type: 'paragraph',
                attrs: { blockId: 'same-block' },
              },
            ],
          },
        ],
      }),
    ).toThrow(/duplicate blockId/);
  });

  it('rejects a whitespace-only blockId', () => {
    expect(() =>
      parseEditorDocument({
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { blockId: '   ' } }],
      }),
    ).toThrow(/blockId/);
  });

  it.each(['image', 'callout'])('rejects the future %s node until an editor extension supports it', type => {
    expect(() =>
      parseVersionedDocument(
        {
          type: 'doc',
          content: [{ type, attrs: { blockId: `${type}-1` } }],
        },
        1,
      ),
    ).toThrow(/unknown node type/);
  });

  it('rejects version 2 highlight marks when validating the version 1 schema', () => {
    expect(() =>
      parseVersionedDocument(
        {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: 'paragraph-1' },
              content: [{ type: 'text', text: 'Not highlighted yet', marks: [{ type: 'highlight' }] }],
            },
          ],
        },
        1,
      ),
    ).toThrow(/unknown mark type/);
  });

  it.each([
    {
      name: 'a text node directly under the document root',
      document: { type: 'doc', content: [{ type: 'text', text: 'This would be lost' }] },
    },
    {
      name: 'a paragraph directly under a bullet list',
      document: {
        type: 'doc',
        content: [
          {
            type: 'bulletList',
            attrs: { blockId: 'bullet-list-1' },
            content: [{ type: 'paragraph', attrs: { blockId: 'paragraph-1' } }],
          },
        ],
      },
    },
  ])('rejects structurally invalid content: $name', ({ document }) => {
    expect(() => parseEditorDocument(document)).toThrow(/Invalid editor document/);
  });

  it('accepts a representative legacy nested document in the actual editor schema', () => {
    const document = parseEditorDocument(representativePhaseOneDocument);
    const schema = getSchema(createEditorExtensions());

    expect(() => schema.nodeFromJSON(document).check()).not.toThrow();
    expect(document).toEqual(representativePhaseOneDocument);
  });
});
