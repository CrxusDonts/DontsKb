import { createEmptyDocument } from '@dontskb/editor';
import { describe, expect, it } from 'vitest';

import { Document } from '../../../../../src/modules/knowledge/domain/document';
import { assertValidTreeMove, DocumentTreeCycleError, normalizeSiblingOrder } from '../../../../../src/modules/knowledge/domain/document-tree';

const workspaceId = 'ws-1' as never;

describe('normalizeSiblingOrder', () => {
  it('repairs duplicate legacy keys deterministically without mutating the source snapshots', () => {
    const siblings = [snapshot('c', null), snapshot('a', null), snapshot('b', null)];
    expect(normalizeSiblingOrder(siblings).map(({ id, sortOrder }) => ({ id, sortOrder }))).toEqual([
      { id: 'a', sortOrder: 'a0' },
      { id: 'b', sortOrder: 'a1' },
      { id: 'c', sortOrder: 'a2' },
    ]);
    expect(siblings.map(({ sortOrder }) => sortOrder)).toEqual(['a0', 'a0', 'a0']);
  });

  it('preserves distinct keys and native case-sensitive order', () => {
    const siblings = [{ ...snapshot('lower', null), sortOrder: 'aa' }, { ...snapshot('upper', null), sortOrder: 'aZ' }];
    expect(normalizeSiblingOrder(siblings).map(({ sortOrder }) => sortOrder)).toEqual(['aZ', 'aa']);
  });
});

function snapshot(id: string, parentId: string | null) {
  return Document.create({
    id: id as never,
    workspaceId,
    title: id,
    parentId: parentId as never,
    content: createEmptyDocument(`block-${id}`),
    now: new Date('2026-09-05T00:00:00Z'),
  }).snapshot();
}

describe('assertValidTreeMove', () => {
  it('rejects parenting a document to itself', () => {
    expect(() => assertValidTreeMove({
      documentId: 'self' as never,
      targetParentId: 'self' as never,
      documents: [snapshot('self', null)],
    })).toThrow(DocumentTreeCycleError);
  });

  it('rejects moving a document beneath its descendant', () => {
    expect(() => assertValidTreeMove({
      documentId: 'parent' as never,
      targetParentId: 'child' as never,
      documents: [snapshot('parent', null), snapshot('child', 'parent')],
    })).toThrow(DocumentTreeCycleError);
  });

  it('allows moving a document to the root', () => {
    expect(() => assertValidTreeMove({
      documentId: 'child' as never,
      targetParentId: null,
      documents: [snapshot('parent', null), snapshot('child', 'parent')],
    })).not.toThrow();
  });

  it('does not reject a move because an unrelated subtree contains a cycle', () => {
    expect(() => assertValidTreeMove({
      documentId: 'moving' as never,
      targetParentId: 'target' as never,
      documents: [
        snapshot('moving', null),
        snapshot('target', null),
        snapshot('unrelated-a', 'unrelated-b'),
        snapshot('unrelated-b', 'unrelated-a'),
      ],
    })).not.toThrow();
  });
});
