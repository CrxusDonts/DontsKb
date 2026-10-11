import { type EditorDocument, fromMarkdown } from '@dontskb/editor';

const paragraph = (blockId: string, text: string) => ({
  type: 'paragraph',
  attrs: { blockId },
  content: [{ type: 'text', text }],
});
const heading = (blockId: string, text: string, level = 2) => ({
  type: 'heading',
  attrs: { blockId, level },
  content: [{ type: 'text', text }],
});
// Synthetic representative content; no account or persistent document writes.
export const editorStructureContent: EditorDocument = {
  type: 'doc',
  content: [
    paragraph('structure-intro', '把论点、证据和流程放在同一篇文档里。内容块提供清晰的层次，格式操作留在正文之外。'),
    heading('structure-heading', '提示与结构'),
    {
      type: 'callout',
      attrs: { blockId: 'structure-callout', kind: 'tip' },
      content: [
        paragraph(
          'structure-callout-text',
          '先写清楚问题，再补充来源。提示框可以突出需要读者留意的背景，而不打断主线。',
        ),
      ],
    },
    heading('structure-columns-heading', '分栏排版'),
    {
      type: 'columns',
      attrs: { blockId: 'structure-columns', ratios: [60, 40] },
      content: [
        {
          type: 'column',
          attrs: { blockId: 'structure-left' },
          content: [
            heading('structure-left-title', '设计思路', 3),
            paragraph(
              'structure-left-text',
              '主栏说明完整的思路与证据，副栏保留可以在阅读时快速核对的要点。拖动两栏之间的分隔线可以调整比例。',
            ),
          ],
        },
        {
          type: 'column',
          attrs: { blockId: 'structure-right' },
          content: [
            heading('structure-right-title', '检查清单', 3),
            paragraph('structure-right-text', '内容完整 · 引用清楚 · 修改可撤销'),
          ],
        },
      ],
    },
    {
      type: 'columns',
      attrs: { blockId: 'structure-three-columns', ratios: [33, 34, 33] },
      content: ['问题', '证据', '结论'].map((title, index) => ({
        type: 'column',
        attrs: { blockId: `structure-third-${index}` },
        content: [
          heading(`structure-third-title-${index}`, title, 3),
          paragraph(
            `structure-third-text-${index}`,
            ['提出需要回答的问题。', '保留来源与验证过程。', '写出明确的判断。'][index]!,
          ),
        ],
      })),
    },
    {
      type: 'details',
      attrs: { blockId: 'structure-details' },
      content: [
        {
          type: 'detailsSummary',
          attrs: { blockId: 'structure-summary' },
          content: [{ type: 'text', text: '展开审阅记录' }],
        },
        {
          type: 'detailsContent',
          attrs: { blockId: 'structure-details-content' },
          content: [
            paragraph('structure-details-text', '详细的推导与检查结果可以保留在折叠块中，需要时继续阅读和修改。'),
          ],
        },
      ],
    },
    heading('structure-table-heading', '结构化比较'),
    ...(fromMarkdown('| 内容块 | 适用场景 |\n| --- | --- |\n| 分栏 | 并排比较思路和证据 |\n| 图表 | 说明流程与依赖 |')
      .content.content ?? []),
  ],
};
