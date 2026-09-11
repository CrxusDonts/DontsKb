import type { EditorDocument } from '@dontskb/editor';
import { createAssetContent } from '../../../src/features/assets/asset-content';

const paragraph = (blockId: string, text?: string) => ({
  type: 'paragraph' as const,
  attrs: { blockId },
  ...(text === undefined ? {} : { content: [{ type: 'text' as const, text }] }),
});
const asset = (blockId: string, assetId: string, filename: string, mimeType: string) => ({
  blockId,
  assetId,
  filename,
  mimeType,
  size: 128,
  alt: null,
});
export const blockStatesContent: EditorDocument = {
  type: 'doc',
  content: [
    paragraph('empty-paragraph'),
    ...([1, 2, 3] as const).map(level => ({ type: 'heading' as const, attrs: { blockId: `empty-h${level}`, level } })),
    { type: 'blockquote', attrs: { blockId: 'quote' }, content: [paragraph('empty-quote')] },
    {
      type: 'bulletList',
      attrs: { blockId: 'bullets' },
      content: [{ type: 'listItem', attrs: { blockId: 'bullet-item' }, content: [paragraph('empty-bullet')] }],
    },
    {
      type: 'orderedList',
      attrs: { blockId: 'ordered' },
      content: [{ type: 'listItem', attrs: { blockId: 'ordered-item' }, content: [paragraph('empty-ordered')] }],
    },
    {
      type: 'taskList',
      attrs: { blockId: 'tasks' },
      content: [
        { type: 'taskItem', attrs: { blockId: 'task-item', checked: false }, content: [paragraph('empty-task')] },
      ],
    },
    { type: 'callout', attrs: { blockId: 'callout', kind: 'note' }, content: [paragraph('empty-callout')] },
    { type: 'codeBlock', attrs: { blockId: 'empty-code', language: null } },
    {
      type: 'callout',
      attrs: { blockId: 'nested-callout', kind: 'warning' },
      content: [
        {
          type: 'codeBlock',
          attrs: { blockId: 'long-code', language: 'typescript' },
          content: [{ type: 'text', text: `const value = '${'abcdefgh'.repeat(40)}';` }],
        },
      ],
    },
    paragraph('long-text', 'https://example.test/' + 'longsegment'.repeat(30)),
    {
      type: 'assetImage',
      attrs: asset('image', '00000000-0000-4000-8000-000000000001', '示例图片.svg', 'image/svg+xml'),
    },
    {
      type: 'assetImage',
      attrs: asset('failed-image', '00000000-0000-4000-8000-000000000002', '失败图片.png', 'image/png'),
    },
    {
      type: 'attachment',
      attrs: asset(
        'attachment',
        '00000000-0000-4000-8000-000000000003',
        'long-filename-'.repeat(20) + '.txt',
        'text/plain',
      ),
    },
    { type: 'horizontalRule', attrs: { blockId: 'divider' } },
    paragraph('last-paragraph', '结束'),
  ],
};

// Only the external byte boundary is replaced; production node views and Blob cleanup remain real.
async function loadFixtureAsset(assetId: string): Promise<Blob> {
  if (assetId !== '00000000-0000-4000-8000-000000000001') throw new Error('Fixture resource unavailable');
  return new Blob(
    [
      '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="240"><rect width="1200" height="240" fill="#d7decf"/></svg>',
    ],
    { type: 'image/svg+xml' },
  );
}

export const fixtureAssetContent = createAssetContent({
  fetch,
  access: { load: loadFixtureAsset, imageSource: loadFixtureAsset },
  createObjectURL: blob => URL.createObjectURL(blob),
  revokeObjectURL: url => URL.revokeObjectURL(url),
  subscribe: () => () => {},
});
