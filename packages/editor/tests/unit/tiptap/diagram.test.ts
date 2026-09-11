import { expect, it } from 'vitest';
import { parseEditorDocument, parseVersionedDocument, extractAssetReferences, toMarkdown } from '../../../src';
const content = {
  type: 'doc' as const,
  content: [
    {
      type: 'diagram',
      attrs: {
        blockId: 'diagram',
        title: '系统图',
        sourceAssetId: '00000000-0000-4000-8000-000000000001',
        previewAssetId: '00000000-0000-4000-8000-000000000002',
      },
    },
  ],
};
it('validates diagram identity and both immutable asset references', () => {
  expect(parseEditorDocument(content)).toEqual(content);
  expect(extractAssetReferences(content)).toHaveLength(2);
  expect(() => parseVersionedDocument(content, 5)).toThrow();
  expect(() =>
    parseEditorDocument({
      type: 'doc',
      content: [{ ...content.content[0], attrs: { ...content.content[0]!.attrs, previewAssetId: null } }],
    }),
  ).toThrow();
  const exported = toMarkdown(content, { assetHref: id => `https://export.test/assets/${id}`, documentHref: () => '' });
  expect(exported.markdown).toContain('/assets/00000000-0000-4000-8000-000000000001');
  expect(exported.markdown).toContain('/assets/00000000-0000-4000-8000-000000000002');
});

it('rejects a shared source/preview identity before inserting duplicate asset-reference rows', () => {
  const invalid = {
    ...content,
    content: [
      {
        ...content.content[0]!,
        attrs: { ...content.content[0]!.attrs, previewAssetId: content.content[0]!.attrs.sourceAssetId },
      },
    ],
  };
  expect(() => parseEditorDocument(invalid)).toThrow(/distinct assets/);
  expect(
    parseEditorDocument({
      type: 'doc',
      content: [
        {
          type: 'diagram',
          attrs: { blockId: 'empty', title: '未保存图表', sourceAssetId: null, previewAssetId: null },
        },
      ],
    }),
  ).toBeTruthy();
});
