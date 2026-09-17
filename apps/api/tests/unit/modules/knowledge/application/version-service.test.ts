import { createEmptyDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId, WorkspaceId } from '@dontskb/shared';
import { describe, expect, it } from 'vitest';

import { Document } from '../../../../../src/modules/knowledge/domain/document';
import type { DocumentRepository } from '../../../../../src/modules/knowledge/domain/document-repository';
import {
  createDocumentVersion,
  type DocumentVersion,
  type DocumentVersionId,
} from '../../../../../src/modules/knowledge/domain/document-version';
import type {
  DocumentVersionPage,
  DocumentVersionRepository,
} from '../../../../../src/modules/knowledge/domain/document-version-repository';
import {
  DocumentNotFoundError,
  DocumentVersionNotFoundError,
} from '../../../../../src/modules/knowledge/application/knowledge-errors';
import type { DocumentVersionWritePort } from '../../../../../src/modules/knowledge/application/document-write-port';
import { VersionService } from '../../../../../src/modules/knowledge/application/version-service';

const actor = {
  userId: 'user-1' as never,
  workspaceId: 'workspace-1' as never,
} satisfies ActorContext;

class VersionFixtures implements DocumentRepository, DocumentVersionRepository, DocumentVersionWritePort {
  readonly documents = new Map<string, Document>();
  readonly versions = new Map<string, DocumentVersion>();
  checkpointCalls: unknown[] = [];
  restoreCalls: unknown[] = [];

  async findById(workspaceId: WorkspaceId, id: DocumentId) {
    const document = this.documents.get(id);
    return document?.snapshot().workspaceId === workspaceId ? document : null;
  }

  async listTree() {
    return [];
  }

  async listActive() {
    return [...this.documents.values()];
  }

  async listTrashed() {
    return [];
  }

  async list(workspaceId: WorkspaceId, documentId: DocumentId): Promise<DocumentVersionPage> {
    return {
      items: [...this.versions.values()]
        .filter(version => {
          const snapshot = version.snapshot();
          return snapshot.workspaceId === workspaceId && snapshot.documentId === documentId;
        })
        .map(version => version.metadata()),
      nextCursor: null,
    };
  }

  async findVersion(workspaceId: WorkspaceId, documentId: DocumentId, versionId: DocumentVersionId) {
    const version = this.versions.get(versionId);
    const snapshot = version?.snapshot();
    return snapshot?.workspaceId === workspaceId && snapshot.documentId === documentId ? version! : null;
  }

  async checkpoint(input: Parameters<DocumentVersionWritePort['checkpoint']>[0]) {
    this.checkpointCalls.push(input);
    const document = this.documents.get(input.documentId)!.snapshot();
    return createDocumentVersion({
      id: 'checkpoint-version',
      document,
      actorId: input.actorId,
      source: 'web',
      reason: 'checkpoint',
      summary: document.title,
      createdAt: input.now,
    }).metadata();
  }

  async restore(input: Parameters<DocumentVersionWritePort['restore']>[0]) {
    this.restoreCalls.push(input);
    return this.documents.get(input.documentId)!.snapshot();
  }
}

function seed(fixtures: VersionFixtures, workspaceId = actor.workspaceId) {
  const document = Document.create({
    id: 'document-1' as never,
    workspaceId,
    title: 'Current',
    content: createEmptyDocument('current-block'),
    now: new Date('2026-09-05T00:00:00.000Z'),
  });
  fixtures.documents.set('document-1', document);
  const version = createDocumentVersion({
    id: 'version-1',
    document: document.snapshot(),
    actorId: actor.userId,
    source: 'web',
    reason: 'initial',
    summary: 'Current',
    createdAt: new Date('2026-09-05T00:00:00.000Z'),
  });
  fixtures.versions.set('version-1', version);
  return document;
}

describe('VersionService', () => {
  it('creates a checkpoint only through a current-revision transaction', async () => {
    const fixtures = new VersionFixtures();
    seed(fixtures);
    const service = new VersionService(fixtures, fixtures, fixtures);
    const now = new Date('2026-09-05T00:05:00.000Z');

    await service.checkpoint(actor, 'document-1' as never, { baseRevision: 1, now });

    expect(fixtures.checkpointCalls).toEqual([
      {
        workspaceId: actor.workspaceId,
        documentId: 'document-1',
        actorId: actor.userId,
        baseRevision: 1,
        now,
      },
    ]);
  });

  it('does not expose versions from another workspace', async () => {
    const fixtures = new VersionFixtures();
    seed(fixtures, 'workspace-2' as never);
    const service = new VersionService(fixtures, fixtures, fixtures);

    await expect(service.list(actor, 'document-1' as never, { limit: 20 })).rejects.toThrow(DocumentNotFoundError);
    await expect(service.get(actor, 'document-1' as never, 'version-1' as never)).rejects.toThrow(
      DocumentNotFoundError,
    );
  });

  it('reports a version from another document as missing', async () => {
    const fixtures = new VersionFixtures();
    const document = seed(fixtures);
    fixtures.versions.set(
      'foreign-version',
      createDocumentVersion({
        id: 'foreign-version',
        document: { ...document.snapshot(), id: 'document-2' as never },
        actorId: actor.userId,
        source: 'web',
        reason: 'checkpoint',
        summary: 'Foreign',
        createdAt: new Date('2026-09-05T00:01:00.000Z'),
      }),
    );
    const service = new VersionService(fixtures, fixtures, fixtures);

    await expect(service.get(actor, 'document-1' as never, 'foreign-version' as never)).rejects.toThrow(
      DocumentVersionNotFoundError,
    );
  });
});
