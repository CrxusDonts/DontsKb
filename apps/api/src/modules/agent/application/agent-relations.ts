import { extractInternalDocumentLinks } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import type { BacklinkService } from '../../knowledge/application/backlink-service';
import type { DocumentService } from '../../knowledge/application/document-service';
import type { TagService } from '../../knowledge/application/tag-service';

const pageSize = 30;
export class AgentRelations {
  constructor(
    private readonly documents: DocumentService,
    private readonly tags: TagService,
    private readonly backlinks: BacklinkService,
    private readonly appOrigin?: string,
  ) {}

  async read(actor: ActorContext, documentId: DocumentId, offset = 0) {
    const document = await this.documents.get(actor, documentId);
    const [tags, backlinks, tree] = await Promise.all([
      this.tags.listDocumentTags(actor, documentId),
      this.backlinks.list(actor, documentId),
      this.documents.listTree(actor),
    ]);
    const active = new Map(tree.map(item => [item.id, item]));
    const outgoing = extractInternalDocumentLinks(document.content, { appOrigin: this.appOrigin }).flatMap(link => {
      const target = active.get(link.targetDocumentId as DocumentId);
      return target
        ? [
            {
              kind: 'outgoing',
              documentId: link.targetDocumentId,
              title: target.title,
              blockId: link.targetBlockId,
              sourceBlockId: link.sourceBlockId,
            },
          ]
        : [];
    });
    const items = [
      ...tree
        .filter(item => item.parentId === documentId)
        .map(item => ({ kind: 'child', documentId: item.id, title: item.title })),
      ...backlinks.map(item => ({ kind: 'backlink', ...item })),
      ...outgoing,
    ];
    return {
      documentId,
      revision: document.revision,
      tags: tags.map(tag => tag.name),
      parent: tree.find(item => item.id === document.parentId) ?? null,
      items: items.slice(offset, offset + pageSize),
      total: items.length,
      nextOffset: offset + pageSize < items.length ? offset + pageSize : null,
    };
  }
}
