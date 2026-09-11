import { describe, expect, it } from 'vitest';

import {
  extractAssetReferences,
  extractPlainText,
  extractSearchBlocks,
  parseEditorDocument,
  type EditorDocument,
} from '../../src/index';

const imageAssetId = '00000000-0000-4000-8000-000000000010';
const attachmentAssetId = '00000000-0000-4000-8000-000000000011';
const imageAttributes = {
  blockId: 'image-block',
  assetId: imageAssetId,
  filename: 'diagram.png',
  mimeType: 'image/png',
  size: 128,
  alt: 'System diagram',
};

const documentWithAssets = {
  type: 'doc',
  content: [
    {
      type: 'assetImage',
      attrs: imageAttributes,
    },
    {
      type: 'attachment',
      attrs: {
        blockId: 'attachment-block',
        assetId: attachmentAssetId,
        filename: 'architecture.pdf',
        mimeType: 'application/pdf',
        size: 256,
      },
    },
  ],
} satisfies EditorDocument;

describe('asset references', () => {
  it('extracts canonical asset and block identities in document order', () => {
    expect(extractAssetReferences(documentWithAssets)).toEqual([
      { assetId: imageAssetId, blockId: 'image-block' },
      { assetId: attachmentAssetId, blockId: 'attachment-block' },
    ]);
  });

  it('round-trips canonical image and attachment atoms without local upload state', () => {
    const parsed = parseEditorDocument(documentWithAssets);

    expect(parsed.content?.[0]?.attrs?.assetId).toBe(imageAssetId);
    expect(parsed).toEqual(documentWithAssets);
    expect(JSON.stringify(parsed)).not.toContain('blob:');
  });

  it('includes attachment filenames in plaintext and search projections', () => {
    const parsed = parseEditorDocument(documentWithAssets);

    expect(extractPlainText(parsed)).toBe('System diagram\narchitecture.pdf');
    expect(extractSearchBlocks(parsed)).toEqual([
      { blockId: 'image-block', text: 'System diagram' },
      { blockId: 'attachment-block', text: 'architecture.pdf' },
    ]);
  });

  it.each([
    {
      name: 'an invalid asset id',
      attrs: { ...imageAttributes, assetId: 'not-a-uuid' },
    },
    {
      name: 'a blank filename',
      attrs: { ...imageAttributes, filename: '   ' },
    },
    {
      name: 'a negative size',
      attrs: { ...imageAttributes, size: -1 },
    },
    {
      name: 'local preview state',
      attrs: { ...imageAttributes, previewUrl: 'blob:local-preview' },
    },
    {
      name: 'upload state',
      attrs: { ...imageAttributes, uploadState: 'uploading' },
    },
  ])('rejects an asset node with $name', ({ attrs }) => {
    expect(() =>
      parseEditorDocument({
        type: 'doc',
        content: [{ type: 'assetImage', attrs }],
      }),
    ).toThrow(/Invalid editor document/);
  });
});
