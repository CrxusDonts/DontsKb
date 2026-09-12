import { CURRENT_CONTENT_SCHEMA_VERSION, type EditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId, WorkspaceId } from '@dontskb/shared';
import { describe, expect, it } from 'vitest';

import { Document } from '../../../../../src/modules/knowledge/domain/document';
import type { DocumentRepository } from '../../../../../src/modules/knowledge/domain/document-repository';
import { DocumentContentService } from '../../../../../src/modules/knowledge/application/document-content-service';
import { ContentProtocolError } from '../../../../../src/modules/knowledge/application/content-protocol-errors';
import {
  DocumentNotFoundError,
  RevisionConflictError,
} from '../../../../../src/modules/knowledge/application/knowledge-errors';

const actor = { userId: 'user-1', workspaceId: 'ws-1' } as unknown as ActorContext;
const documentId = '00000000-0000-4000-8000-00000000000c' as DocumentId;

const paragraph = (blockId: string, text: string) => ({
  type: 'paragraph',
  attrs: { blockId },
  content: [{ type: 'text', text }],
});
const content: EditorDocument = {
  type: 'doc',
  content: [
    paragraph('p1', 'first'),
    {
      type: 'assetImage',
      attrs: {
        blockId: 'img1',
        assetId: '00000000-0000-4000-8000-0000000000b1',
        filename: 'photo.png',
        mimeType: 'image/png',
        size: 1,
        alt: null,
      },
    },
    { type: 'blockquote', attrs: { blockId: 'q1' }, content: [paragraph('p2', 'nested')] },
  ],
};

function repositoryWith(document: Document | null): DocumentRepository {
  return { findById: async () => document } as unknown as DocumentRepository;
}

function activeDocument(): Document {
  return Document.create({
    id: documentId,
    workspaceId: 'ws-1' as WorkspaceId,
    title: 'Page',
    content,
    now: new Date('2026-01-01T00:00:00Z'),
  });
}

describe('DocumentContentService.read', () => {
  it('returns view content with schema version and asset references', async () => {
    const service = new DocumentContentService(repositoryWith(activeDocument()));
    const result = await service.read(actor, documentId, { view: 'markdown' });
    expect(result).toMatchObject({
      documentId,
      revision: 1,
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
      view: 'markdown',
      hasMore: false,
      nextCursor: null,
    });
    expect(result.text).toContain('first');
    expect(result.assetReferences).toEqual([{ assetId: '00000000-0000-4000-8000-0000000000b1', blockId: 'img1' }]);
  });

  it('scopes asset references to the selected block subtree', async () => {
    const service = new DocumentContentService(repositoryWith(activeDocument()));
    const selected = await service.read(actor, documentId, { blockId: 'q1' });
    expect(selected.assetReferences).toEqual([]);
    const image = await service.read(actor, documentId, { blockId: 'img1' });
    expect(image.assetReferences).toEqual([{ assetId: '00000000-0000-4000-8000-0000000000b1', blockId: 'img1' }]);
  });

  it('throws DocumentNotFoundError for missing documents', async () => {
    const service = new DocumentContentService(repositoryWith(null));
    await expect(service.read(actor, documentId, {})).rejects.toThrowError(DocumentNotFoundError);
  });
});

describe('DocumentContentService.compile', () => {
  it('compiles edits into normalized operations against the base revision', async () => {
    const service = new DocumentContentService(repositoryWith(activeDocument()));
    const result = await service.compile(actor, documentId, {
      baseRevision: 1,
      edits: [{ type: 'replace_text', blockId: 'p1', find: 'first', replace: 'renamed' }],
    });
    expect(result).toMatchObject({ documentId, baseRevision: 1, title: null });
    expect(result.operations).toEqual([
      { type: 'replaceBlockContent', blockId: 'p1', content: [{ type: 'text', text: 'renamed' }] },
    ]);
    expect(result.warnings).toEqual([]);
  });

  it('rejects a stale base revision with RevisionConflictError', async () => {
    const service = new DocumentContentService(repositoryWith(activeDocument()));
    await expect(service.compile(actor, documentId, { baseRevision: 2, title: 'New' })).rejects.toThrowError(
      RevisionConflictError,
    );
  });

  it('rejects compiles without edits or title at the input boundary', async () => {
    const service = new DocumentContentService(repositoryWith(activeDocument()));
    try {
      await service.compile(actor, documentId, { baseRevision: 1 });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ContentProtocolError);
      expect((error as ContentProtocolError).code).toBe('invalid_arguments');
    }
  });

  it('accepts title-only compiles', async () => {
    const service = new DocumentContentService(repositoryWith(activeDocument()));
    const result = await service.compile(actor, documentId, { baseRevision: 1, title: 'New title' });
    expect(result.operations).toEqual([]);
    expect(result.title).toBe('New title');
  });
});
