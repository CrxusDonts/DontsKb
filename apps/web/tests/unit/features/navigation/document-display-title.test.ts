import { expect, it } from 'vitest';
import { documentDisplayTitle } from '../../../../src/features/navigation/document-display-title';

it('skips empty blocks and joins marked inline text without inventing spaces', () => {
  expect(
    documentDisplayTitle('未命名页面', {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: '  ' }] },
        {
          type: 'blockquote',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: '第一' },
                { type: 'text', text: '句。第二句。', marks: [{ type: 'bold' }] },
              ],
            },
          ],
        },
      ],
    }),
  ).toBe('第一句。');
});

it('keeps named titles, uses honest fallbacks and truncates without splitting Unicode characters', () => {
  expect(documentDisplayTitle('正式标题', undefined, '正文摘要')).toBe('正式标题');
  expect(documentDisplayTitle('未命名页面')).toBe('未命名页面');
  expect(documentDisplayTitle('', undefined, '可用的搜索摘要')).toBe('可用的搜索摘要');
  expect(documentDisplayTitle('未命名页面', undefined, '海'.repeat(41))).toBe(`${'海'.repeat(40)}…`);
});

it('uses the first nonempty projected block and the first English sentence as a label', () => {
  expect(documentDisplayTitle('未命名页面', undefined, '\n首个文本块\n下个文本块')).toBe('首个文本块');
  expect(documentDisplayTitle('未命名页面', undefined, 'First sentence. Next sentence.')).toBe('First sentence.');
});
