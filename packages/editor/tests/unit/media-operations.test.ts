import { describe, expect, it } from 'vitest';
import { buildDiagramReplacement, buildImageReplacement } from '../../src/media-operations';
import { applyContentOperations } from '../../src/content-operations';
import type { EditorBlock } from '../../src/content-schema';
const oldId = '00000000-0000-4000-8000-000000000001';
const newId = '00000000-0000-4000-8000-000000000002';
const thirdId = '00000000-0000-4000-8000-000000000003';
const image: EditorBlock = {
  type: 'assetImage',
  attrs: {
    blockId: 'image',
    assetId: oldId,
    filename: 'old.png',
    mimeType: 'image/png',
    size: 10,
    alt: '说明',
    widthPercent: 60,
    alignment: 'right',
  },
};
describe('semantic media replacement', () => {
  it('changes file metadata while preserving image identity and presentation', () => {
    const original = structuredClone(image);
    const operation = buildImageReplacement(image, {
      id: newId,
      filename: 'new.jpg',
      mimeType: 'image/jpeg',
      size: 20,
    });
    expect(operation).toEqual({
      type: 'updateBlockAttributes',
      blockId: 'image',
      attributes: { assetId: newId, filename: 'new.jpg', mimeType: 'image/jpeg', size: 20 },
    });
    const result = applyContentOperations({ type: 'doc', content: [image] }, [operation]);
    expect(result.content.content?.[0]?.attrs).toMatchObject({
      blockId: 'image',
      alt: '说明',
      widthPercent: 60,
      alignment: 'right',
      assetId: newId,
    });
    expect(image).toEqual(original);
  });
  it('rejects nonimages and invalid metadata', () => {
    const asset = { id: newId, filename: 'new.png', mimeType: 'image/png', size: 20 };
    expect(() => buildImageReplacement({ ...image, type: 'attachment' }, asset)).toThrow();
    expect(() => buildImageReplacement(image, { ...asset, mimeType: 'text/plain' })).toThrow();
    expect(() => buildImageReplacement(image, { ...asset, size: -1 })).toThrow();
  });
  it('replaces diagram resources as one operation preserving title', () => {
    const diagram = {
      type: 'diagram',
      attrs: { blockId: 'd', title: '标题', sourceAssetId: null, previewAssetId: null },
    };
    expect(
      buildDiagramReplacement(diagram, { id: newId, mimeType: 'text/plain' }, { id: thirdId, mimeType: 'image/png' }),
    ).toEqual({
      type: 'updateBlockAttributes',
      blockId: 'd',
      attributes: { sourceAssetId: newId, previewAssetId: thirdId },
    });
    expect(diagram.attrs.title).toBe('标题');
    expect(() =>
      buildDiagramReplacement(diagram, { id: newId, mimeType: 'text/plain' }, { id: newId, mimeType: 'image/png' }),
    ).toThrow();
    expect(() =>
      buildDiagramReplacement(
        { ...diagram, attrs: { ...diagram.attrs, sourceAssetId: oldId } },
        { id: newId, mimeType: 'text/plain' },
        { id: thirdId, mimeType: 'image/png' },
      ),
    ).toThrow();
    expect(() =>
      buildDiagramReplacement(diagram, { id: newId, mimeType: 'image/png' }, { id: thirdId, mimeType: 'image/png' }),
    ).toThrow();
  });
});
