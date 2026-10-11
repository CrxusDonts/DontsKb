import { getSchema } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import {
  applyContentOperations,
  buildDiagramReplacement,
  buildImageReplacement,
  fromMarkdown,
  getContentCapabilities,
  migrateEditorDocument,
  parseVersionedDocument,
  toMarkdown,
  validateContentAttributes,
  type EditorBlock,
} from '../../src/index';
import { createContentExtensions } from '../../src/tiptap/create-content-extensions';

const assetId = '00000000-0000-4000-8000-000000000001';
const nextId = '00000000-0000-4000-8000-000000000002';
const previewId = '00000000-0000-4000-8000-000000000003';
const image: EditorBlock = {
  type: 'assetImage',
  attrs: { blockId: 'image', assetId, filename: 'image.png', mimeType: 'image/png', size: 100 },
};
const diagram: EditorBlock = {
  type: 'diagram',
  attrs: { blockId: 'diagram', title: '图表', sourceAssetId: null, previewAssetId: null },
};
const code: EditorBlock = {
  type: 'codeBlock',
  attrs: { blockId: 'code', language: 'typescript' },
  content: [{ type: 'text', text: 'const count = 1;' }],
};
const html: EditorBlock = {
  type: 'htmlEmbed',
  attrs: {
    blockId: 'html',
    assetId,
    filename: 'chart.html',
    mimeType: 'text/html',
    size: 100,
    title: '图表',
    caption: null,
    height: 420,
    externalResources: false,
  },
};

describe('whole block height format 10', () => {
  it.each([image, diagram, code, html])('validates bounded nullable height on $type in format 10', block => {
    for (const blockHeight of [160, 640, 1600, null, undefined]) {
      expect(validateContentAttributes(block.type, { ...block.attrs, blockHeight }, 10)).toEqual([]);
    }
    for (const blockHeight of [159, 1601, 420.5, '420', false]) {
      expect(validateContentAttributes(block.type, { ...block.attrs, blockHeight }, 10)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'invalid_attributes', path: ['attrs', 'blockHeight'] }),
        ]),
      );
    }
  });

  it('keeps old schemas and persisted history unchanged and rejects the new attribute even when null', () => {
    for (const [block, firstVersion] of [
      [image, 1],
      [diagram, 6],
      [code, 1],
      [html, 8],
    ] as const) {
      for (let version = firstVersion; version <= 9; version++) {
        expect(validateContentAttributes(block.type, { ...block.attrs, blockHeight: null }, version)).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ code: 'unknown_attribute', path: ['attrs', 'blockHeight'] }),
          ]),
        );
        expect(
          getContentCapabilities(version).nodes.find(node => node.type === block.type)?.attributes,
        ).not.toHaveProperty('blockHeight');
      }
    }
    const old = { type: 'doc', content: [image, diagram, code, html] };
    expect(parseVersionedDocument(old, 9)).toEqual(old);
    expect(migrateEditorDocument(old, 9)).toEqual({ content: old, contentSchemaVersion: 10 });
    const latest = getSchema(createContentExtensions()).nodeFromJSON(old).toJSON();
    expect(latest.content.map((block: EditorBlock) => block.attrs?.blockHeight)).toEqual([null, null, null, null]);
    expect(validateContentAttributes('attachment', { ...image.attrs, blockHeight: 400 }, 10)).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'unknown_attribute', path: ['attrs', 'blockHeight'] })]),
    );
  });

  it.each([null, 640])('round trips HTML whole height %s without changing the old preview height', blockHeight => {
    const content = { type: 'doc' as const, content: [{ ...html, attrs: { ...html.attrs, blockHeight } }] };
    const exported = toMarkdown(content, { assetHref: () => './chart.html', documentHref: () => '' });
    expect(exported.warnings).toEqual([]);
    expect(exported.markdown).toContain(`"blockHeight":${blockHeight}`);
    const imported = fromMarkdown(exported.markdown, {
      assetReference: () => ({ assetId, filename: 'chart.html', mimeType: 'text/html', size: 100 }),
    });
    expect(imported.contentSchemaVersion).toBe(10);
    expect(imported.warnings).toEqual([]);
    expect(imported.content.content?.[0]?.attrs).toMatchObject({ blockHeight, height: 420 });
  });

  it.each(['typescript', 'mermaid'])('reports omitted whole height while preserving %s source', language => {
    const content = {
      type: 'doc' as const,
      content: [{ ...code, attrs: { ...code.attrs, language, blockHeight: 640 } }],
    };
    const exported = toMarkdown(content, { assetHref: () => '', documentHref: () => '' });
    expect(exported.warnings).toEqual([
      expect.objectContaining({
        code: 'LOSSY_FORMAT',
        path: 'document.content[0]',
        message: expect.stringMatching(/height/),
      }),
    ]);
    expect(exported.markdown).toContain('const count = 1;');
  });

  it('replaces image, diagram and HTML resources while retaining the whole height', () => {
    const sizedImage = { ...image, attrs: { ...image.attrs, blockHeight: 500 } };
    const sizedDiagram = { ...diagram, attrs: { ...diagram.attrs, blockHeight: 600 } };
    const sizedHtml = { ...html, attrs: { ...html.attrs, blockHeight: 700 } };
    const result = applyContentOperations({ type: 'doc', content: [sizedImage, sizedDiagram, sizedHtml] }, [
      buildImageReplacement(sizedImage, { id: nextId, filename: 'next.png', mimeType: 'image/png', size: 200 }),
      buildDiagramReplacement(
        sizedDiagram,
        { id: nextId, mimeType: 'text/plain' },
        { id: previewId, mimeType: 'image/png' },
      ),
      {
        type: 'updateBlockAttributes',
        blockId: 'html',
        attributes: { assetId: nextId, filename: 'next.html', size: 200 },
      },
    ]);
    expect(result.content.content?.map(block => block.attrs?.blockHeight)).toEqual([500, 600, 700]);
  });
});
