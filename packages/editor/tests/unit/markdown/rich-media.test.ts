import { expect, it } from 'vitest';
import { parseEditorDocument, extractPlainText } from '../../../src/content-schema';
import { extractSearchBlocks } from '../../../src/projections';
import { fromMarkdown, toMarkdown } from '../../../src/markdown/markdown-codec';
import { CURRENT_CONTENT_SCHEMA_VERSION } from '../../../src/content-schema-version';
import { parseVersionedDocument } from '../../../src/content-validation';
const source = '00000000-0000-4000-8000-000000000001';
const preview = '00000000-0000-4000-8000-000000000002';
const context = { assetHref: (id: string) => `https://export.test/assets/${id}`, documentHref: () => '/page' };
it('exports diagram preview and editable source separately and indexes title', () => {
  const doc = parseEditorDocument({
    type: 'doc',
    content: [
      {
        type: 'diagram',
        attrs: { blockId: 'diagram', title: '架构图', sourceAssetId: source, previewAssetId: preview },
      },
    ],
  });
  const result = toMarkdown(doc, context);
  expect(result.markdown).toContain(`![架构图](https://export.test/assets/${preview})`);
  expect(result.markdown).toContain(`/assets/${source}`);
  expect(result.markdown).toContain('.drawio');
  expect(result.warnings).toHaveLength(1);
  expect(extractPlainText(doc)).toBe('架构图');
  expect(extractSearchBlocks(doc)).toEqual([{ blockId: 'diagram', text: '架构图' }]);
});
it('flattens columns in reading order while warning about layout, retaining image label', () => {
  const doc = parseEditorDocument({
    type: 'doc',
    content: [
      {
        type: 'columns',
        attrs: { blockId: 'columns', ratios: [50, 50] },
        content: [
          {
            type: 'column',
            attrs: { blockId: 'left' },
            content: [{ type: 'paragraph', attrs: { blockId: 'text' }, content: [{ type: 'text', text: '第一列' }] }],
          },
          {
            type: 'column',
            attrs: { blockId: 'right' },
            content: [
              {
                type: 'assetImage',
                attrs: {
                  blockId: 'image',
                  assetId: preview,
                  filename: '图.png',
                  mimeType: 'image/png',
                  size: 1,
                  alt: '第二列图片说明',
                  widthPercent: 50,
                  alignment: 'right',
                },
              },
            ],
          },
        ],
      },
    ],
  });
  const result = toMarkdown(doc, context);
  expect(result.markdown).toContain('第一列\n\n![第二列图片说明]');
  expect(result.warnings).toHaveLength(2);
  expect(extractPlainText(doc)).toBe('第一列\n第二列图片说明');
  expect(extractSearchBlocks(doc).map(block => block.text)).toEqual(['第一列', '第二列图片说明']);
});
it('imports new content in the current schema', () => {
  const imported = fromMarkdown('旧正文');
  expect(imported.contentSchemaVersion).toBe(CURRENT_CONTENT_SCHEMA_VERSION);
  expect(extractPlainText(parseVersionedDocument(imported.content, CURRENT_CONTENT_SCHEMA_VERSION))).toBe('旧正文');
});
