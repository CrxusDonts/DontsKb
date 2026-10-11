import { describe, expect, it } from 'vitest';
import {
  attachmentAttributesPatch,
  attachmentBlock,
  diagramBlock,
  imageBlock,
  htmlBlock,
  type ImagePresentation,
  type MediaBlock,
} from '../../src/media';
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
const current = { blockId: 'b1', assetId: 'old', filename: 'old.png', mimeType: 'image/png', size: 1, alt: 'kept' };

type ImageCase = {
  name: string;
  input: { asset: AssetMetadata; alt?: string | null } & ImagePresentation;
  rejects?: boolean;
  block?: MediaBlock;
  attrs?: Record<string, unknown>;
  altNull?: boolean;
  withoutBlockId?: boolean;
};

type DiagramCase = {
  name: string;
  input: { source: AssetMetadata; preview: AssetMetadata; title?: string } & ImagePresentation;
  rejects?: boolean;
  type?: MediaBlock['type'];
  attrs?: Record<string, unknown>;
  titleUndefined?: boolean;
};

type AttachmentCase = {
  name: string;
  call: () => Record<string, unknown>;
  rejects?: boolean;
  verify?: (result: Record<string, unknown>) => void;
};

describe('media blocks', () => {
  const imageCases: ImageCase[] = [
    {
      name: 'builds an image block from asset metadata',
      input: { asset: assetA },
      block: {
        type: 'assetImage',
        attrs: { assetId: assetA.id, filename: 'pixel.png', mimeType: 'image/png', size: 1234 },
      },
      withoutBlockId: true,
    },
    {
      name: 'merges image presentation attributes when provided',
      input: { asset: assetA, alt: 'A pixel', widthPercent: 80, alignment: 'center' },
      attrs: {
        assetId: assetA.id,
        filename: 'pixel.png',
        mimeType: 'image/png',
        size: 1234,
        alt: 'A pixel',
        widthPercent: 80,
        alignment: 'center',
      },
    },
    {
      name: 'keeps an explicit null alt',
      input: { asset: assetA, alt: null },
      altNull: true,
    },
    { name: 'rejects non-image assets', input: { asset: pdf }, rejects: true },
    {
      name: 'rejects image widths below the supported range',
      input: { asset: assetA, widthPercent: 19 },
      rejects: true,
    },
    {
      name: 'rejects image widths above the supported range',
      input: { asset: assetA, widthPercent: 101 },
      rejects: true,
    },
    {
      name: 'rejects unsupported image alignments',
      input: { asset: assetA, alignment: 'top' as never },
      rejects: true,
    },
  ];

  it.each(imageCases)('$name', ({ input, rejects, block, attrs, altNull, withoutBlockId }) => {
    if (rejects) {
      expect(() => imageBlock(input)).toThrow(SdkError);
      return;
    }
    const built = imageBlock(input);
    if (block !== undefined) expect(built).toEqual(block);
    if (attrs !== undefined) expect(built.attrs).toEqual(attrs);
    if (altNull) expect(built.attrs).toHaveProperty('alt', null);
    if (withoutBlockId) expect(built.attrs).not.toHaveProperty('blockId');
  });

  const diagramCases: DiagramCase[] = [
    {
      name: 'builds a diagram block from a text source and PNG preview',
      input: { source, preview, title: 'Flow', widthPercent: 50, alignment: 'left' },
      type: 'diagram',
      attrs: {
        sourceAssetId: source.id,
        previewAssetId: preview.id,
        title: 'Flow',
        widthPercent: 50,
        alignment: 'left',
      },
    },
    {
      name: 'omits the diagram title when it is not provided',
      input: { source, preview },
      titleUndefined: true,
    },
    { name: 'rejects diagram sources with wrong MIME types', input: { source: pdf, preview }, rejects: true },
    { name: 'rejects diagram previews that are not PNG images', input: { source, preview: source }, rejects: true },
    {
      name: 'rejects diagram titles beyond the length limit',
      input: { source, preview, title: 'x'.repeat(201) },
      rejects: true,
    },
  ];

  it.each(diagramCases)('$name', ({ input, rejects, type, attrs, titleUndefined }) => {
    if (rejects) {
      expect(() => diagramBlock(input)).toThrow(SdkError);
      return;
    }
    const built = diagramBlock(input);
    if (type !== undefined) expect(built.type).toBe(type);
    if (attrs !== undefined) expect(built.attrs).toEqual(attrs);
    if (titleUndefined) expect(built.attrs.title).toBeUndefined();
  });

  const attachmentCases: AttachmentCase[] = [
    {
      name: 'builds an attachment block from asset metadata',
      call: () => attachmentBlock({ asset: pdf }),
      verify: block =>
        expect(block).toEqual({
          type: 'attachment',
          attrs: { assetId: pdf.id, filename: 'doc.pdf', mimeType: 'application/pdf', size: 9000 },
        }),
    },
    {
      name: 'patches attachment attributes with new asset metadata while keeping presentation',
      call: () => attachmentAttributesPatch(current, assetA),
      verify: patch => {
        expect(patch).toEqual({ assetId: assetA.id, filename: 'pixel.png', mimeType: 'image/png', size: 1234 });
        expect({ ...current, ...patch }).toMatchObject({ blockId: 'b1', alt: 'kept', assetId: assetA.id });
      },
    },
    {
      name: 'patches attributes onto a block without existing asset fields',
      call: () => attachmentAttributesPatch({}, assetA),
      verify: patch =>
        expect(patch).toEqual({ assetId: assetA.id, filename: 'pixel.png', mimeType: 'image/png', size: 1234 }),
    },
    {
      name: 'rejects attachment patches with unusable MIME types',
      call: () => attachmentAttributesPatch({}, { ...assetA, mimeType: '' }),
      rejects: true,
    },
    {
      name: 'rejects attachment patches with negative sizes',
      call: () => attachmentAttributesPatch({}, { ...assetA, size: -1 }),
      rejects: true,
    },
    {
      name: 'rejects attachment blocks without a filename',
      call: () => attachmentBlock({ asset: { ...assetA, filename: '' } }),
      rejects: true,
    },
  ];

  it.each(attachmentCases)('$name', ({ call, rejects, verify }) => {
    if (rejects) {
      expect(call).toThrow(SdkError);
      return;
    }
    verify?.(call());
  });
});

const html = asset('0d3f4d1e-1000-4000-8000-000000000005', 'report.html', 'text/html', 100);
describe('whole-block media height', () => {
  it.each([null, 160, 640, 1600])('keeps whole-block height %s in image, diagram and HTML builders', blockHeight => {
    const blocks = [
      imageBlock({ asset: assetA, blockHeight }),
      diagramBlock({ source, preview, blockHeight }),
      htmlBlock({ asset: html, title: 'Report', widthPercent: 60, alignment: 'right', blockHeight }),
    ];
    for (const block of blocks) expect(block.attrs.blockHeight).toBe(blockHeight);
    expect(blocks[2]?.attrs).toMatchObject({ height: 420, widthPercent: 60, alignment: 'right' });
  });
  it.each([159, 1601, 420.5, '420'])('rejects invalid whole-block height %s in all media builders', blockHeight => {
    expect(() => imageBlock({ asset: assetA, blockHeight } as never)).toThrow(SdkError);
    expect(() => diagramBlock({ source, preview, blockHeight } as never)).toThrow(SdkError);
    expect(() => htmlBlock({ asset: html, title: 'Report', blockHeight } as never)).toThrow(SdkError);
  });
});
describe('HTML block builders', () => {
  it('uses validated immutable metadata and explicit presentation defaults without a block identity', () => {
    expect(htmlBlock({ asset: html, title: 'Report' })).toEqual({
      type: 'htmlEmbed',
      attrs: {
        assetId: html.id,
        filename: html.filename,
        mimeType: 'text/html',
        size: 100,
        title: 'Report',
        caption: null,
        height: 420,
        externalResources: true,
      },
    });
  });
  it('retains explicit caption, height and disabled external resources', () => {
    expect(
      htmlBlock({ asset: html, title: 'Report', caption: 'Local', height: 960, externalResources: false }).attrs,
    ).toMatchObject({ caption: 'Local', height: 960, externalResources: false });
  });
  it.each([
    { asset: pdf, title: 'Report' },
    { asset: { ...html, size: 5242881 }, title: 'Report' },
    { asset: { ...html, size: 0 }, title: 'Report' },
    { asset: html, title: ' ' },
    { asset: html, title: 'x'.repeat(201) },
    { asset: html, title: 'Report', height: 279 },
    { asset: html, title: 'Report', height: 420.5 },
    { asset: html, title: 'Report', caption: 'x'.repeat(2001) },
  ])('rejects unsupported HTML metadata or presentation', input => {
    expect(() => htmlBlock(input)).toThrow(SdkError);
  });
});
