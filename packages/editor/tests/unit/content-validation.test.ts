import { describe, expect, it } from 'vitest';
import {
  validateContentAttributes,
  validateContentNode,
  validateDocumentContent,
  getContentCapabilities,
} from '../../src/content-validation';
import { parseEditorDocument } from '../../src/content-schema';

const image = {
  blockId: 'image',
  assetId: '11111111-1111-4111-8111-111111111111',
  filename: 'photo.png',
  mimeType: 'image/png',
  size: 10,
};
const paragraph = { type: 'paragraph', attrs: { blockId: 'p' } };
describe('layered content validation', () => {
  it.each(['constructor', '__proto__', 'toString'])('treats %s as an unknown node without throwing', type => {
    expect(validateContentAttributes(type, {})[0]?.code).toBe('unknown_node');
    expect(validateContentNode({ type })[0]?.code).toBe('unknown_node');
  });
  it('returns a structured issue for cyclic or excessively nested input', () => {
    const cyclic: { type: string; content: unknown[] } = { type: 'blockquote', content: [] };
    cyclic.content.push(cyclic);
    expect(validateContentNode(cyclic)[0]?.code).toBe('invalid_shape');
    let deep: unknown = paragraph;
    for (let depth = 0; depth < 2_000; depth++)
      deep = { type: 'blockquote', attrs: { blockId: `b${depth}` }, content: [deep] };
    expect(validateContentNode(deep)[0]?.code).toBe('invalid_shape');
  });
  it('validates column ratios separately from their child-count correspondence', () => {
    expect(validateContentAttributes('columns', { blockId: 'c', ratios: 'broken' })[0]?.code).toBe(
      'invalid_attributes',
    );
    expect(validateContentAttributes('columns', { blockId: 'c', ratios: [50, 50] })).toEqual([]);
    expect(validateContentAttributes('columns', { blockId: 'c', ratios: [10, 90] })[0]?.code).toBe(
      'invalid_attributes',
    );
  });
  it('validates image attributes independently and locates invalid fields', () => {
    expect(validateContentAttributes('assetImage', image)).toEqual([]);
    expect(validateContentAttributes('assetImage', { ...image, widthPercent: 5 })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'invalid_attributes', blockId: 'image', path: ['attrs', 'widthPercent'] }),
      ]),
    );
  });
  it('rejects half-published diagrams without requiring a document', () => {
    expect(
      validateContentAttributes('diagram', { blockId: 'diagram', sourceAssetId: image.assetId, previewAssetId: null }),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'invalid_attributes', blockId: 'diagram', path: ['attrs'] }),
      ]),
    );
    expect(
      validateContentAttributes('diagram', { blockId: 'diagram', sourceAssetId: null, previewAssetId: null }),
    ).toEqual([]);
  });
  it('distinguishes attribute and subtree checks', () => {
    expect(validateContentAttributes('paragraph', { blockId: 'p' })).toEqual([]);
    expect(validateContentNode({ ...paragraph, content: [{ type: 'assetImage', attrs: image }] })).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'invalid_structure', blockId: 'p' })]),
    );
  });
  it('validates a standalone column without inventing its external parent', () => {
    expect(validateContentNode({ type: 'column', attrs: { blockId: 'col' }, content: [paragraph] })).toEqual([]);
  });
  it('reports duplicate IDs at their location and keeps parser enforcement', () => {
    const document = { type: 'doc', content: [paragraph, paragraph] };
    expect(validateDocumentContent(document)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'duplicate_block_id', path: ['content', 1, 'attrs', 'blockId'], blockId: 'p' }),
      ]),
    );
    expect(() => parseEditorDocument(document)).toThrow(/duplicate blockId/);
  });
  it('rejects misplaced columns at the full document boundary', () => {
    expect(
      validateDocumentContent({
        type: 'doc',
        content: [{ type: 'column', attrs: { blockId: 'col' }, content: [paragraph] }],
      }),
    ).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'invalid_structure' })]));
  });
  it('honors version-specific node and attribute availability', () => {
    expect(validateContentAttributes('diagram', { blockId: 'd' }, 5)[0]?.code).toBe('unknown_node');
    expect(validateContentAttributes('assetImage', { ...image, widthPercent: 50 }, 5)).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'unknown_attribute', path: ['attrs', 'widthPercent'] })]),
    );
    expect(validateDocumentContent({}, 999)[0]?.code).toBe('unsupported_version');
  });
  it('reports malformed JSON without throwing or normalizing input', () => {
    expect(validateContentNode({ ...paragraph, content: 'invalid' })[0]?.code).toBe('invalid_shape');
    const input = { type: 'diagram', attrs: { blockId: 'd', sourceAssetId: null, previewAssetId: null } };
    const before = structuredClone(input);
    expect(validateContentNode(input)).toEqual([]);
    expect(input).toEqual(before);
  });
  it('reports nested attribute paths and block context', () => {
    expect(
      validateDocumentContent({ type: 'doc', content: [{ type: 'assetImage', attrs: { ...image, size: -1 } }] }),
    ).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: ['content', 0, 'attrs', 'size'], blockId: 'image' })]),
    );
  });
  it('derives capabilities from the declared schema and returns detached metadata', () => {
    const imageType = getContentCapabilities().nodes.find(node => node.type === 'assetImage')!;
    expect(imageType.assetAttributes).toEqual(['assetId']);
    expect(imageType.attributes).toHaveProperty('widthPercent');
    expect(getContentCapabilities(5).nodes.find(node => node.type === 'assetImage')!.attributes).not.toHaveProperty(
      'widthPercent',
    );
    expect(getContentCapabilities(5).nodes.some(node => node.type === 'diagram')).toBe(false);
    imageType.assetAttributes.push('bad');
    expect(getContentCapabilities().nodes.find(node => node.type === 'assetImage')!.assetAttributes).toEqual([
      'assetId',
    ]);
  });
});

it.each([0, 7, 1.5, '2', null])('rejects unsupported heading level %s', level => {
  expect(
    validateContentAttributes('heading', { blockId: 'h', level }).some(issue => issue.code === 'invalid_attributes'),
  ).toBe(true);
});
it.each([1, 2, 3, 4, 5, 6])('accepts heading level %s', level => {
  expect(validateContentAttributes('heading', { blockId: 'h', level })).toEqual([]);
});
