import { CURRENT_CONTENT_SCHEMA_VERSION } from '@dontskb/editor';
import { createEmptyDocument } from '@dontskb/editor';
import { describe, expect, it } from 'vitest';

import { Document } from '../../../../../src/modules/knowledge/domain/document';
import {
  createDocumentVersion,
  hasSameVersionContent,
} from '../../../../../src/modules/knowledge/domain/document-version';

describe('document version', () => {
  it('keeps an immutable copy of title and structured content', () => {
    const content = createEmptyDocument('original-block');
    const document = Document.create({
      id: 'document-1' as never,
      workspaceId: 'workspace-1' as never,
      title: 'Original',
      content,
      now: new Date('2026-09-05T00:00:00.000Z'),
    }).snapshot();

    const version = createDocumentVersion({
      id: 'version-1',
      document,
      actorId: 'user-1' as never,
      source: 'web',
      reason: 'checkpoint',
      summary: 'Original',
      createdAt: new Date('2026-09-05T00:01:00.000Z'),
    });
    content.content![0]!.attrs!.blockId = 'mutated-outside';
    version.snapshot().content.content![0]!.attrs!.blockId = 'mutated-return-value';

    expect(version.snapshot()).toMatchObject({
      id: 'version-1',
      documentId: 'document-1',
      revision: 1,
      title: 'Original',
      content: createEmptyDocument('original-block'),
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
      actorId: 'user-1',
      source: 'web',
      reason: 'checkpoint',
    });
  });

  it('compares only the versioned title, content and schema', () => {
    const original = Document.create({
      id: 'document-1' as never,
      workspaceId: 'workspace-1' as never,
      title: 'Original',
      content: createEmptyDocument('block-1'),
      now: new Date('2026-09-05T00:00:00.000Z'),
    }).snapshot();
    const version = createDocumentVersion({
      id: 'version-1',
      document: original,
      actorId: 'user-1' as never,
      source: 'web',
      reason: 'initial',
      summary: 'Original',
      createdAt: original.createdAt,
    }).snapshot();

    expect(hasSameVersionContent(version, { ...original, parentId: 'parent-2' as never, revision: 42 })).toBe(true);
    expect(hasSameVersionContent(version, { ...original, title: 'Renamed' })).toBe(false);
    expect(hasSameVersionContent(version, { ...original, content: createEmptyDocument('block-2') })).toBe(false);
  });
});
