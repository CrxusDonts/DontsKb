import { getSchema } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { CONTENT_TYPE_DEFINITIONS, getContentTypeDefinition } from '../../src/content-definitions';
import { createContentExtensions } from '../../src/tiptap/create-content-extensions';
import { extractPlainText, type EditorDocument } from '../../src/content-schema';
import { extractSearchBlocks } from '../../src/projections';
import { extractAssetReferences } from '../../src/asset-references';

const sourceAssetId = '00000000-0000-4000-8000-000000000010';
const previewAssetId = '00000000-0000-4000-8000-000000000011';

describe('content definitions', () => {
  it('covers every current schema node and returns no definition for unknown names', () => {
    expect(Object.keys(CONTENT_TYPE_DEFINITIONS).sort()).toEqual(
      Object.keys(getSchema(createContentExtensions()).nodes).sort(),
    );
    expect(getContentTypeDefinition('futureNode')).toBeUndefined();
    expect(getContentTypeDefinition('toString')).toBeUndefined();
  });

  it('validates diagram resource pairing and image presentation through their existing rules', () => {
    const diagram = getContentTypeDefinition('diagram')!;
    expect(() =>
      diagram.validateAttributes!({
        type: 'diagram',
        attrs: { blockId: 'diagram', sourceAssetId, previewAssetId: null },
      }),
    ).toThrow(/saved together/);
    expect(() =>
      diagram.validateAttributes!({
        type: 'diagram',
        attrs: { blockId: 'diagram', sourceAssetId, previewAssetId: sourceAssetId },
      }),
    ).toThrow(/distinct/);
    expect(() =>
      getContentTypeDefinition('assetImage')!.validateAttributes!({
        type: 'assetImage',
        attrs: {
          blockId: 'image',
          assetId: sourceAssetId,
          filename: 'image.png',
          mimeType: 'image/png',
          size: 1,
          widthPercent: -1,
        },
      }),
    ).toThrow();
  });

  it('preserves different document and search text semantics alongside media references', () => {
    const document: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'paragraph' },
          content: [
            { type: 'text', text: '前' },
            { type: 'hardBreak' },
            { type: 'internalLink', attrs: { targetDocumentId: sourceAssetId, targetBlockId: null, label: '链接' } },
            { type: 'text', text: '后' },
          ],
        },
        { type: 'assetImage', attrs: { blockId: 'image', assetId: previewAssetId, filename: 'fallback.png', alt: '' } },
        { type: 'diagram', attrs: { blockId: 'diagram', title: '架构', sourceAssetId, previewAssetId } },
      ],
    };
    expect(extractPlainText(document)).toBe('前后\nfallback.png\n架构');
    expect(extractSearchBlocks(document)).toEqual([
      { blockId: 'paragraph', text: '前\n链接后' },
      { blockId: 'image', text: 'fallback.png' },
      { blockId: 'diagram', text: '架构' },
    ]);
    expect(extractAssetReferences(document)).toEqual([
      { blockId: 'image', assetId: previewAssetId },
      { blockId: 'diagram', assetId: sourceAssetId },
      { blockId: 'diagram', assetId: previewAssetId },
    ]);
  });
});
