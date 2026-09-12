import { expect, it } from 'vitest';
import { createBlockCitation } from '../../../../../src/modules/agent/application/agent-citations';
const source = {
  documentId: 'document',
  revision: 3,
  title: '存储方案',
  content: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: 'block one' },
        content: [{ type: 'text', text: '本地使用 MinIO 测试 S3 协议。' }],
      },
    ],
  },
};
it('binds an exact excerpt to a real block and revision', () => {
  const citation = createBlockCitation(source, 'block one', 'MinIO 测试 S3', 3);
  expect(citation).toMatchObject({
    revision: 3,
    excerpt: 'MinIO 测试 S3',
    url: '/documents/document?block=block%20one',
  });
  expect(createBlockCitation(source, 'block one', 'MinIO 测试 S3', 3).citationId).toBe(citation.citationId);
});
it('rejects fabricated quotes, missing blocks and stale revisions', () => {
  expect(() => createBlockCitation(source, 'block one', '使用 AWS', 3)).toThrow('invalid_arguments');
  expect(() => createBlockCitation(source, 'other', 'MinIO', 3)).toThrow('not_found');
  expect(() => createBlockCitation(source, 'block one', 'MinIO', 2)).toThrow('revision_conflict');
});
