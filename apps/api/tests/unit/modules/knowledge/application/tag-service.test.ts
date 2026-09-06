import type { ActorContext, DocumentId, WorkspaceId } from '@dontskb/shared';
import { describe, expect, it } from 'vitest';

import type {
  NormalizedTagName,
  Tag,
  TagRepository,
} from '../../../../../src/modules/knowledge/domain/tag-repository';
import {
  InvalidTagNameError,
  TooManyDocumentTagsError,
} from '../../../../../src/modules/knowledge/application/knowledge-errors';
import { DocumentNotFoundError } from '../../../../../src/modules/knowledge/application/knowledge-errors';
import { TagService } from '../../../../../src/modules/knowledge/application/tag-service';

const actor = {
  userId: 'user-1' as never,
  workspaceId: 'workspace-1' as never,
} satisfies ActorContext;

class InMemoryTagRepository implements TagRepository {
  readonly documents = new Map<DocumentId, WorkspaceId>();
  readonly tagsByWorkspace = new Map<WorkspaceId, Tag[]>();
  readonly documentTagIds = new Map<DocumentId, string[]>();
  readonly replaceRequests: Array<{
    workspaceId: WorkspaceId;
    documentId: DocumentId;
    tags: readonly NormalizedTagName[];
  }> = [];
  readonly listWorkspaceRequests: Array<{
    workspaceId: WorkspaceId;
    normalizedPrefix: string;
  }> = [];

  async listWorkspaceTags(
    workspaceId: WorkspaceId,
    normalizedPrefix: string,
  ): Promise<readonly Tag[]> {
    this.listWorkspaceRequests.push({ workspaceId, normalizedPrefix });
    return (this.tagsByWorkspace.get(workspaceId) ?? [])
      .filter((tag) => tag.normalizedName.startsWith(normalizedPrefix));
  }

  async listDocumentTags(
    workspaceId: WorkspaceId,
    documentId: DocumentId,
  ): Promise<readonly Tag[] | null> {
    if (this.documents.get(documentId) !== workspaceId) {
      return null;
    }

    const tagIds = new Set(this.documentTagIds.get(documentId) ?? []);
    return (this.tagsByWorkspace.get(workspaceId) ?? [])
      .filter((tag) => tagIds.has(tag.id));
  }

  async replaceDocumentTags(input: {
    workspaceId: WorkspaceId;
    documentId: DocumentId;
    tags: readonly NormalizedTagName[];
  }): Promise<readonly Tag[] | null> {
    this.replaceRequests.push(input);
    if (this.documents.get(input.documentId) !== input.workspaceId) {
      return null;
    }

    const workspaceTags = this.tagsByWorkspace.get(input.workspaceId) ?? [];
    const tagsByNormalizedName = new Map(
      workspaceTags.map((tag) => [tag.normalizedName, tag]),
    );
    const selected = input.tags.map((candidate) => {
      const existing = tagsByNormalizedName.get(candidate.normalizedName);
      if (existing !== undefined) {
        return existing;
      }
      const created: Tag = {
        id: `tag-${workspaceTags.length + 1}`,
        workspaceId: input.workspaceId,
        ...candidate,
      };
      workspaceTags.push(created);
      tagsByNormalizedName.set(candidate.normalizedName, created);
      return created;
    });
    this.tagsByWorkspace.set(input.workspaceId, workspaceTags);
    this.documentTagIds.set(input.documentId, selected.map((tag) => tag.id));
    return selected;
  }
}

function createService(repository = new InMemoryTagRepository()) {
  return { repository, service: new TagService(repository) };
}

describe('TagService', () => {
  it('normalizes and deduplicates names while retaining the first display name', async () => {
    const { repository, service } = createService();
    const documentId = 'document-1' as DocumentId;
    repository.documents.set(documentId, actor.workspaceId);

    await expect(service.replaceDocumentTags(
      actor,
      documentId,
      [' TypeScript ', 'typescript', 'ＫＢ', '知识库'],
    )).resolves.toEqual([
      {
        id: 'tag-1',
        workspaceId: actor.workspaceId,
        name: 'TypeScript',
        normalizedName: 'typescript',
      },
      {
        id: 'tag-2',
        workspaceId: actor.workspaceId,
        name: 'ＫＢ',
        normalizedName: 'kb',
      },
      {
        id: 'tag-3',
        workspaceId: actor.workspaceId,
        name: '知识库',
        normalizedName: '知识库',
      },
    ]);
    expect(repository.replaceRequests).toEqual([{
      workspaceId: actor.workspaceId,
      documentId,
      tags: [
        { name: 'TypeScript', normalizedName: 'typescript' },
        { name: 'ＫＢ', normalizedName: 'kb' },
        { name: '知识库', normalizedName: '知识库' },
      ],
    }]);
  });

  it('keeps the display name from the first workspace insertion', async () => {
    const { repository, service } = createService();
    const firstDocumentId = 'document-1' as DocumentId;
    const secondDocumentId = 'document-2' as DocumentId;
    repository.documents.set(firstDocumentId, actor.workspaceId);
    repository.documents.set(secondDocumentId, actor.workspaceId);

    await service.replaceDocumentTags(actor, firstDocumentId, ['TypeScript']);

    await expect(service.replaceDocumentTags(actor, secondDocumentId, ['TYPESCRIPT']))
      .resolves.toEqual([
        expect.objectContaining({ name: 'TypeScript', normalizedName: 'typescript' }),
      ]);
  });

  it('normalizes a workspace tag prefix and scopes it to the actor workspace', async () => {
    const { repository, service } = createService();
    repository.tagsByWorkspace.set(actor.workspaceId, [{
      id: 'tag-1',
      workspaceId: actor.workspaceId,
      name: 'TypeScript',
      normalizedName: 'typescript',
    }]);

    await expect(service.listWorkspaceTags(actor, ' ＴＹＰＥ ')).resolves.toEqual([
      expect.objectContaining({ name: 'TypeScript' }),
    ]);
    expect(repository.listWorkspaceRequests).toEqual([{
      workspaceId: actor.workspaceId,
      normalizedPrefix: 'type',
    }]);
  });

  it.each([
    ['', InvalidTagNameError],
    [' \t\n ', InvalidTagNameError],
    ['😀'.repeat(65), InvalidTagNameError],
  ] as const)('rejects an invalid tag name before touching storage', async (name, ErrorType) => {
    const { repository, service } = createService();
    const documentId = 'document-1' as DocumentId;
    repository.documents.set(documentId, actor.workspaceId);

    await expect(service.replaceDocumentTags(actor, documentId, [name]))
      .rejects.toThrow(ErrorType);
    expect(repository.replaceRequests).toEqual([]);
  });

  it('counts astral Unicode characters as one code point each', async () => {
    const { repository, service } = createService();
    const documentId = 'document-1' as DocumentId;
    repository.documents.set(documentId, actor.workspaceId);

    await expect(service.replaceDocumentTags(actor, documentId, ['😀'.repeat(64)]))
      .resolves.toEqual([
        expect.objectContaining({ name: '😀'.repeat(64) }),
      ]);
  });

  it('rejects more than twenty document tags before touching storage', async () => {
    const { repository, service } = createService();
    const documentId = 'document-1' as DocumentId;
    repository.documents.set(documentId, actor.workspaceId);

    await expect(service.replaceDocumentTags(
      actor,
      documentId,
      Array.from({ length: 21 }, (_, index) => `tag-${index}`),
    )).rejects.toThrow(TooManyDocumentTagsError);
    expect(repository.replaceRequests).toEqual([]);
  });

  it('applies the twenty-tag limit after normalized duplicates are removed', async () => {
    const { repository, service } = createService();
    const documentId = 'document-1' as DocumentId;
    repository.documents.set(documentId, actor.workspaceId);

    await expect(service.replaceDocumentTags(
      actor,
      documentId,
      Array.from({ length: 21 }, () => ' Same tag '),
    )).resolves.toEqual([
      expect.objectContaining({ name: 'Same tag', normalizedName: 'same tag' }),
    ]);
  });

  it('reports the same not-found result for missing and cross-workspace documents', async () => {
    const { repository, service } = createService();
    const missingDocumentId = 'missing-document' as DocumentId;
    const otherWorkspaceDocumentId = 'other-document' as DocumentId;
    repository.documents.set(otherWorkspaceDocumentId, 'workspace-2' as WorkspaceId);

    for (const documentId of [missingDocumentId, otherWorkspaceDocumentId]) {
      await expect(service.listDocumentTags(actor, documentId))
        .rejects.toThrow(DocumentNotFoundError);
      await expect(service.replaceDocumentTags(actor, documentId, ['Private']))
        .rejects.toThrow(DocumentNotFoundError);
    }
  });

  it('lists only tags attached to the requested document in the actor workspace', async () => {
    const { repository, service } = createService();
    const documentId = 'document-1' as DocumentId;
    repository.documents.set(documentId, actor.workspaceId);
    repository.tagsByWorkspace.set(actor.workspaceId, [
      { id: 'tag-1', workspaceId: actor.workspaceId, name: 'Keep', normalizedName: 'keep' },
      { id: 'tag-2', workspaceId: actor.workspaceId, name: 'Other', normalizedName: 'other' },
    ]);
    repository.documentTagIds.set(documentId, ['tag-1']);

    await expect(service.listDocumentTags(actor, documentId)).resolves.toEqual([
      expect.objectContaining({ name: 'Keep' }),
    ]);
  });
});
