import { createEmptyDocument } from '@dontskb/editor';
import { describe, expect, it } from 'vitest';

import { RevisionConflictError } from '../../../../../src/modules/knowledge/application/knowledge-errors';
import { Document } from '../../../../../src/modules/knowledge/domain/document';

const documentId = 'doc-1' as never;
const workspaceId = 'ws-1' as never;

function makeDocumentAtRevision(revision: number): Document {
  const document = Document.create({
    id: documentId,
    workspaceId,
    title: 'Untitled',
    content: createEmptyDocument('block-1'),
    now: new Date('2026-09-05T00:00:00Z'),
  });

  for (let currentRevision = 1; currentRevision < revision; currentRevision += 1) {
    document.rename({
      title: `Title ${currentRevision}`,
      baseRevision: currentRevision,
      now: new Date(`2026-09-05T00:0${currentRevision}:00Z`),
    });
  }

  return document;
}

describe('Document', () => {
  it('increments revision when content is replaced from the expected revision', () => {
    const document = Document.create({
      id: documentId,
      workspaceId,
      title: 'Untitled',
      content: createEmptyDocument('block-1'),
      now: new Date('2026-09-05T00:00:00Z'),
    });

    document.replaceContent({
      content: createEmptyDocument('block-2'),
      baseRevision: 1,
      now: new Date('2026-09-05T00:01:00Z'),
    });

    expect(document.snapshot()).toMatchObject({
      content: createEmptyDocument('block-2'),
      revision: 2,
      updatedAt: new Date('2026-09-05T00:01:00Z'),
    });
  });

  it('does not mutate when content base revision is stale', () => {
    const document = makeDocumentAtRevision(2);
    const before = document.snapshot();

    expect(() => document.replaceContent({
      content: createEmptyDocument('block-2'),
      baseRevision: 1,
      now: new Date('2026-09-05T00:02:00Z'),
    })).toThrow(RevisionConflictError);

    expect(document.snapshot()).toEqual(before);
  });

  it('updates title and content atomically with one revision increment', () => {
    const document = Document.create({
      id: documentId,
      workspaceId,
      title: 'Untitled',
      content: createEmptyDocument('block-1'),
      now: new Date('2026-09-05T00:00:00Z'),
    });

    document.update({
      title: 'Renamed page',
      content: createEmptyDocument('block-2'),
      baseRevision: 1,
      now: new Date('2026-09-05T00:01:00Z'),
    });

    expect(document.snapshot()).toMatchObject({
      title: 'Renamed page',
      content: createEmptyDocument('block-2'),
      revision: 2,
      updatedAt: new Date('2026-09-05T00:01:00Z'),
    });
  });

  it('moves without changing content or block identifiers', () => {
    const parent = Document.create({
      id: documentId,
      workspaceId,
      title: 'Parent',
      content: createEmptyDocument('block-1'),
      now: new Date('2026-09-05T00:00:00Z'),
    });
    const childId = 'doc-2' as never;
    const before = parent.snapshot();
    const moved = Document.hydrate(before);

    moved.move({
      parentId: childId,
      sortOrder: 'a1V',
      baseRevision: 1,
      now: new Date('2026-09-05T00:01:00Z'),
    });

    expect(moved.snapshot()).toMatchObject({
      parentId: childId,
      sortOrder: 'a1V',
      revision: 2,
      content: before.content,
    });
    expect(moved.snapshot().content.content?.[0]?.attrs?.blockId).toBe('block-1');
  });

  it('returns independent snapshots so callers cannot mutate aggregate content', () => {
    const document = Document.create({
      id: documentId,
      workspaceId,
      title: 'Untitled',
      content: createEmptyDocument('block-1'),
      now: new Date('2026-09-05T00:00:00Z'),
    });
    const snapshot = document.snapshot();
    const firstBlock = snapshot.content.content?.[0];
    if (firstBlock?.attrs) {
      firstBlock.attrs.blockId = 'mutated';
    }

    expect(document.snapshot().content).toEqual(createEmptyDocument('block-1'));
  });
});
