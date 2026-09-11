import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { AgentRelations } from '../../../../../src/modules/agent/application/agent-relations';
import type { DocumentService } from '../../../../../src/modules/knowledge/application/document-service';
import type { TagService } from '../../../../../src/modules/knowledge/application/tag-service';
import type { BacklinkService } from '../../../../../src/modules/knowledge/application/backlink-service';
it('returns scoped tags, hierarchy and projected links with bounded continuation', async () => {
  const actor = { userId: randomUUID(), workspaceId: randomUUID() } as ActorContext;
  const id = randomUUID() as DocumentId;
  const target = randomUUID();
  const parent = randomUUID();
  const document = {
    revision: 7,
    parentId: parent,
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'intro' },
          content: [
            { type: 'internalLink', attrs: { targetDocumentId: target, targetBlockId: 'section', label: '参考' } },
          ],
        },
      ],
    },
  };
  const documents = {
    get: vi.fn(async () => document),
    listTree: vi.fn(async () => [
      { id: parent, title: '上级', parentId: null },
      { id: target, title: '关联页', parentId: null },
      ...Array.from({ length: 31 }, (_, i) => ({ id: randomUUID(), title: `子页 ${i}`, parentId: id })),
    ]),
  };
  const tags = { listDocumentTags: vi.fn(async () => [{ name: '架构' }]) };
  const backlinks = {
    list: vi.fn(async () => [{ sourceDocumentId: target, sourceBlockId: 'back', sourceDocumentTitle: '关联页' }]),
  };
  const service = new AgentRelations(
    documents as unknown as DocumentService,
    tags as unknown as TagService,
    backlinks as unknown as BacklinkService,
  );
  const first = await service.read(actor, id);
  expect(first).toMatchObject({ revision: 7, tags: ['架构'], parent: { id: parent }, total: 33, nextOffset: 30 });
  expect(first.items).toHaveLength(30);
  const last = await service.read(actor, id, 30);
  expect(last.nextOffset).toBeNull();
  expect(last.items).toContainEqual({
    kind: 'outgoing',
    documentId: target,
    blockId: 'section',
    sourceBlockId: 'intro',
    title: '关联页',
  });
  expect(documents.get).toHaveBeenCalledWith(actor, id);
  expect(tags.listDocumentTags).toHaveBeenCalledWith(actor, id);
  expect(backlinks.list).toHaveBeenCalledWith(actor, id);
  documents.get.mockRejectedValueOnce(new Error('not found'));
  await expect(service.read(actor, id)).rejects.toThrow('not found');
  expect(tags.listDocumentTags).toHaveBeenCalledTimes(2);
});
