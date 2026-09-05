import type { ActorContext, DocumentId } from '@dontskb/shared';

import type {
  NormalizedTagName,
  Tag,
  TagRepository,
} from '../domain/tag-repository';
import {
  DocumentNotFoundError,
  InvalidTagNameError,
  TooManyDocumentTagsError,
} from './knowledge-errors';

export const maxDocumentTags = 20;
export const maxTagNameCodePoints = 64;

export function normalizeTagName(rawName: string): NormalizedTagName {
  const name = rawName.trim();
  if (name.length === 0 || [...name].length > maxTagNameCodePoints) {
    throw new InvalidTagNameError();
  }
  return {
    name,
    normalizedName: name.normalize('NFKC').toLocaleLowerCase(),
  };
}

function normalizeTagPrefix(rawPrefix: string): string {
  return rawPrefix.trim().normalize('NFKC').toLocaleLowerCase();
}

export class TagService {
  constructor(private readonly tags: TagRepository) {}

  listWorkspaceTags(actor: ActorContext, prefix = ''): Promise<readonly Tag[]> {
    return this.tags.listWorkspaceTags(
      actor.workspaceId,
      normalizeTagPrefix(prefix),
    );
  }

  async listDocumentTags(
    actor: ActorContext,
    documentId: DocumentId,
  ): Promise<readonly Tag[]> {
    const tags = await this.tags.listDocumentTags(actor.workspaceId, documentId);
    if (tags === null) {
      throw new DocumentNotFoundError(documentId);
    }
    return tags;
  }

  async replaceDocumentTags(
    actor: ActorContext,
    documentId: DocumentId,
    rawNames: readonly string[],
  ): Promise<readonly Tag[]> {
    const namesByNormalizedName = new Map<string, NormalizedTagName>();
    for (const rawName of rawNames) {
      const tag = normalizeTagName(rawName);
      if (!namesByNormalizedName.has(tag.normalizedName)) {
        namesByNormalizedName.set(tag.normalizedName, tag);
      }
    }
    if (namesByNormalizedName.size > maxDocumentTags) {
      throw new TooManyDocumentTagsError(maxDocumentTags);
    }

    const tags = await this.tags.replaceDocumentTags({
      workspaceId: actor.workspaceId,
      documentId,
      tags: [...namesByNormalizedName.values()],
    });
    if (tags === null) {
      throw new DocumentNotFoundError(documentId);
    }
    return tags;
  }
}
