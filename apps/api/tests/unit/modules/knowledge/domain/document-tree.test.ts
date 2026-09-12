import { createEmptyDocument } from '@dontskb/editor';
import { describe, expect, it } from 'vitest';

import { Document } from '../../../../../src/modules/knowledge/domain/document';
import {
  assertValidTreeMove,
  DocumentTreeCycleError,
  normalizeSiblingOrder,
  orderDocumentSiblings,
} from '../../../../../src/modules/knowledge/domain/document-tree';

const workspaceId = 'ws-1' as never;

describe('normalizeSiblingOrder', () => {
  it('repairs duplicate legacy keys deterministically without mutating the source snapshots', () => {
    const siblings = [snapshot('c', null, true), snapshot('a', null, true), snapshot('b', null, true)];
    expect(normalizeSiblingOrder(siblings).map(({ id, sortOrder }) => ({ id, sortOrder }))).toEqual([
      { id: 'a', sortOrder: 'a0' },
      { id: 'b', sortOrder: 'a1' },
      { id: 'c', sortOrder: 'a2' },
    ]);
    expect(siblings.map(({ sortOrder }) => sortOrder)).toEqual(['a0', 'a0', 'a0']);
  });

  it('preserves distinct keys and native case-sensitive order', () => {
    const siblings = [
      { ...snapshot('lower', null, true), sortOrder: 'aa' },
      { ...snapshot('upper', null, true), sortOrder: 'aZ' },
    ];
    expect(normalizeSiblingOrder(siblings).map(({ sortOrder }) => sortOrder)).toEqual(['aZ', 'aa']);
  });
});

describe('orderDocumentSiblings', () => {
  it('uses natural title order while a sibling group has never been manually arranged', () => {
    const siblings = [
      { ...snapshot('ten', null), title: '页面 10', sortOrder: 'a0' },
      { ...snapshot('alpha', null), title: '页面 A', sortOrder: 'a1' },
      { ...snapshot('two', null), title: '页面 2', sortOrder: 'a2' },
    ];

    expect(orderDocumentSiblings(siblings).map(({ id }) => id)).toEqual(['two', 'ten', 'alpha']);
  });

  it('uses persisted ranks after the sibling group has been manually arranged', () => {
    const siblings = [
      { ...snapshot('alpha', null, true), title: 'A', sortOrder: 'a2' },
      { ...snapshot('zulu', null, true), title: 'Z', sortOrder: 'a0' },
    ];

    expect(orderDocumentSiblings(siblings).map(({ id }) => id)).toEqual(['zulu', 'alpha']);
  });
});

function snapshot(id: string, parentId: string | null, manualSortOrder = false) {
  return Document.create({
    id: id as never,
    workspaceId,
    title: id,
    parentId: parentId as never,
    content: createEmptyDocument(`block-${id}`),
    manualSortOrder,
    now: new Date('2026-09-05T00:00:00Z'),
  }).snapshot();
}

describe('assertValidTreeMove', () => {
  it('rejects parenting a document to itself', () => {
    expect(() =>
      assertValidTreeMove({
        documentId: 'self' as never,
        targetParentId: 'self' as never,
        documents: [snapshot('self', null)],
      }),
    ).toThrow(DocumentTreeCycleError);
  });

  it('rejects moving a document beneath its descendant', () => {
    expect(() =>
      assertValidTreeMove({
        documentId: 'parent' as never,
        targetParentId: 'child' as never,
        documents: [snapshot('parent', null), snapshot('child', 'parent')],
      }),
    ).toThrow(DocumentTreeCycleError);
  });

  it('allows moving a document to the root', () => {
    expect(() =>
      assertValidTreeMove({
        documentId: 'child' as never,
        targetParentId: null,
        documents: [snapshot('parent', null), snapshot('child', 'parent')],
      }),
    ).not.toThrow();
  });

  it('does not reject a move because an unrelated subtree contains a cycle', () => {
    expect(() =>
      assertValidTreeMove({
        documentId: 'moving' as never,
        targetParentId: 'target' as never,
        documents: [
          snapshot('moving', null),
          snapshot('target', null),
          snapshot('unrelated-a', 'unrelated-b'),
          snapshot('unrelated-b', 'unrelated-a'),
        ],
      }),
    ).not.toThrow();
  });
});
