import { describe, expect, it } from 'vitest';
import { attachmentAttributesPatch, attachmentBlock, diagramBlock, imageBlock } from '../../src/media';
import type { AssetMetadata } from '../../src/assets';
import { SdkError } from '../../src/errors';

const asset = (id: string, filename: string, mimeType: string, size: number): AssetMetadata => ({
  id,
  filename,
  mimeType,
  size,
  sha256: '0'.repeat(64),
  createdAt: '2026-01-01T00:00:00.000Z',
});
const assetA = asset('0d3f4d1e-1000-4000-8000-000000000001', 'pixel.png', 'image/png', 1234);
const source = asset('0d3f4d1e-1000-4000-8000-000000000002', 'flow.drawio', 'text/plain', 500);
const preview = asset('0d3f4d1e-1000-4000-8000-000000000003', 'flow.png', 'image/png', 4000);
const pdf = asset('0d3f4d1e-1000-4000-8000-000000000004', 'doc.pdf', 'application/pdf', 9000);

describe('media blocks', () => {
  it('builds an image block from asset metadata with presentation only when provided', () => {
    expect(imageBlock({ asset: assetA })).toEqual({
      type: 'assetImage',
      attrs: { assetId: assetA.id, filename: 'pixel.png', mimeType: 'image/png', size: 1234 },
    });
    expect(imageBlock({ asset: assetA, alt: 'A pixel', widthPercent: 80, alignment: 'center' }).attrs).toEqual({
      assetId: assetA.id,
      filename: 'pixel.png',
      mimeType: 'image/png',
      size: 1234,
      alt: 'A pixel',
      widthPercent: 80,
      alignment: 'center',
    });
    expect(imageBlock({ asset: assetA, alt: null }).attrs).toHaveProperty('alt', null);
    expect(imageBlock({ asset: assetA }).attrs).not.toHaveProperty('blockId');
  });

  it('rejects non-image assets and out-of-range presentation for images', () => {
    expect(() => imageBlock({ asset: pdf })).toThrow(SdkError);
    expect(() => imageBlock({ asset: assetA, widthPercent: 19 })).toThrow(SdkError);
    expect(() => imageBlock({ asset: assetA, widthPercent: 101 })).toThrow(SdkError);
    expect(() => imageBlock({ asset: assetA, alignment: 'top' as never })).toThrow(SdkError);
  });

  it('builds a diagram block from a text source and PNG preview', () => {
    const block = diagramBlock({ source, preview, title: 'Flow', widthPercent: 50, alignment: 'left' });
    expect(block.type).toBe('diagram');
    expect(block.attrs).toEqual({
      sourceAssetId: source.id,
      previewAssetId: preview.id,
      title: 'Flow',
      widthPercent: 50,
      alignment: 'left',
    });
    expect(diagramBlock({ source, preview }).attrs.title).toBeUndefined();
  });

  it('rejects diagram uploads with wrong MIME types or bad title', () => {
    expect(() => diagramBlock({ source: pdf, preview })).toThrow(SdkError);
    expect(() => diagramBlock({ source, preview: source })).toThrow(SdkError);
    expect(() => diagramBlock({ source, preview, title: 'x'.repeat(201) })).toThrow(SdkError);
  });

  it('builds an attachment block from asset metadata', () => {
    expect(attachmentBlock({ asset: pdf })).toEqual({
      type: 'attachment',
      attrs: { assetId: pdf.id, filename: 'doc.pdf', mimeType: 'application/pdf', size: 9000 },
    });
  });

  it('patches attachment attributes with new asset metadata while keeping presentation', () => {
    const current = { blockId: 'b1', assetId: 'old', filename: 'old.png', mimeType: 'image/png', size: 1, alt: 'kept' };
    const patch = attachmentAttributesPatch(current, assetA);
    expect(patch).toEqual({ assetId: assetA.id, filename: 'pixel.png', mimeType: 'image/png', size: 1234 });
    expect({ ...current, ...patch }).toMatchObject({ blockId: 'b1', alt: 'kept', assetId: assetA.id });
    expect(attachmentAttributesPatch({}, assetA)).toEqual({
      assetId: assetA.id,
      filename: 'pixel.png',
      mimeType: 'image/png',
      size: 1234,
    });
  });

  it('rejects attachment patches with unusable metadata', () => {
    expect(() => attachmentAttributesPatch({}, { ...assetA, mimeType: '' })).toThrow(SdkError);
    expect(() => attachmentAttributesPatch({}, { ...assetA, size: -1 })).toThrow(SdkError);
    expect(() => attachmentBlock({ asset: { ...assetA, filename: '' } })).toThrow(SdkError);
  });
});
