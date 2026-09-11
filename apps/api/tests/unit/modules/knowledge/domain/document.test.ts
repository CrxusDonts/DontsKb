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
  it.each(['  标题  ', ` ${'界'.repeat(500)} `])(
    'normalizes titles consistently on create, rename, update and restore: %s',
    title => {
      const now = new Date('2026-09-08T00:00:00Z');
      const content = createEmptyDocument('title-block');
      const document = Document.create({ id: documentId, workspaceId, title, content, now });
      expect(document.snapshot().title).toBe(title.trim());
      document.rename({ title, baseRevision: 1, now });
      document.update({ title, baseRevision: 2, now });
      document.restore({ title, content, baseRevision: 3, now });
      expect(document.snapshot()).toMatchObject({ title: title.trim(), revision: 4 });
    },
  );

  it.each(['', ' \t\n ', '界'.repeat(501)])('rejects invalid titles without changing aggregate state: %s', title => {
    const document = makeDocumentAtRevision(1);
    const before = document.snapshot();
    const now = new Date();
    expect(() => Document.create({ ...before, title, now })).toThrow('Document title');
    expect(() => document.rename({ title, baseRevision: 1, now })).toThrow('Document title');
    expect(() => document.update({ title, content: createEmptyDocument('new'), baseRevision: 1, now })).toThrow(
      'Document title',
    );
    expect(() => document.restore({ title, content: createEmptyDocument('new'), baseRevision: 1, now })).toThrow(
      'Document title',
    );
    expect(document.snapshot()).toEqual(before);
  });

  it('preserves historical titles while hydrating and editing only content', () => {
    const legacy = { ...makeDocumentAtRevision(1).snapshot(), title: '  Historical title  ' };
    const document = Document.hydrate(legacy);
    expect(document.snapshot()).toEqual(legacy);
    document.replaceContent({ content: createEmptyDocument('new'), baseRevision: 1, now: new Date() });
    expect(document.snapshot().title).toBe(legacy.title);
  });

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

    expect(() =>
      document.replaceContent({
        content: createEmptyDocument('block-2'),
        baseRevision: 1,
        now: new Date('2026-09-05T00:02:00Z'),
      }),
    ).toThrow(RevisionConflictError);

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
