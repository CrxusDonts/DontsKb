import type { ActorContext, DocumentId } from '@dontskb/shared';

import type { Backlink, DocumentLinkRepository } from '../domain/document-link-repository';
import type { DocumentRepository } from '../domain/document-repository';
import { DocumentNotFoundError } from './knowledge-errors';

export class BacklinkService {
  constructor(
    private readonly documents: DocumentRepository,
    private readonly links: DocumentLinkRepository,
  ) {}

  async list(actor: ActorContext, targetDocumentId: DocumentId): Promise<readonly Backlink[]> {
    if ((await this.documents.findById(actor.workspaceId, targetDocumentId)) === null) {
      throw new DocumentNotFoundError(targetDocumentId);
    }
    return this.links.listBacklinks(actor.workspaceId, targetDocumentId);
  }
}
