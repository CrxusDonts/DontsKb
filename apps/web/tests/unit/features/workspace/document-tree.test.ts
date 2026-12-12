import { describe, expect, it } from 'vitest';
import type { DocumentTreeItem } from '../../../../src/features/documents/document-contract';

import {
  type DocumentTreeNode,
  flattenDocumentTree,
  projectDocumentDrop,
} from '../../../../src/features/workspace/tree/document-tree';

function item(
  id: string,
  parentId: string | null,
  sortOrder: string,
  title = id,
  manualSortOrder = true,
): DocumentTreeItem {
  return {
    id,
    title,
    parentId,
    sortOrder,
    manualSortOrder,
    revision: 1,
  };
}

describe('flattenDocumentTree', () => {
  const tree = [
    item('root-b', null, 'b'),
    item('child-b', 'root-a', 'b'),
    item('grandchild', 'child-a', 'a'),
    item('root-a', null, 'a'),
    item('child-a', 'root-a', 'a'),
  ];

  it('sorts roots and nested children with binary sort-order comparison before depth-first flattening', () => {
    expect(flattenDocumentTree(tree, new Set())).toEqual([
      { id: 'root-a', title: 'root-a', parentId: null, sortOrder: 'a', revision: 1, depth: 0 },
      { id: 'child-a', title: 'child-a', parentId: 'root-a', sortOrder: 'a', revision: 1, depth: 1 },
      { id: 'grandchild', title: 'grandchild', parentId: 'child-a', sortOrder: 'a', revision: 1, depth: 2 },
      { id: 'child-b', title: 'child-b', parentId: 'root-a', sortOrder: 'b', revision: 1, depth: 1 },
      { id: 'root-b', title: 'root-b', parentId: null, sortOrder: 'b', revision: 1, depth: 0 },
    ]);
  });

  it('flattens the deepest supported 10,000-page chain without recursive calls', () => {
    const pages = Array.from({ length: 10_000 }, (_, n) => item(String(n), n ? String(n - 1) : null, '0'));
    const result = flattenDocumentTree(pages, new Set());
    expect(result).toHaveLength(pages.length);
    expect(result.at(-1)).toMatchObject({ id: '9999', depth: 9999 });
    expect(flattenDocumentTree(pages, new Set(['1']))).toHaveLength(2);
  });

  it('keeps a collapsed parent visible while omitting all of its descendants', () => {
    expect(flattenDocumentTree(tree, new Set(['root-a'])).map(({ id, depth }) => ({ id, depth }))).toEqual([
      { id: 'root-a', depth: 0 },
      { id: 'root-b', depth: 0 },
    ]);
  });

  it('uses natural title order independently for untouched sibling groups', () => {
    const automatic = [
      item('root-10', null, 'a', '页面 10', false),
      item('root-2', null, 'c', '页面 2', false),
      item('root-a', null, 'b', '页面 A', false),
      item('child-z', 'root-a', 'a', '子页面 Z', false),
      item('child-a', 'root-a', 'z', '子页面 A', false),
    ];

    expect(flattenDocumentTree(automatic, new Set()).map(({ id }) => id)).toEqual([
      'root-2',
      'root-10',
      'root-a',
      'child-a',
      'child-z',
    ]);
  });
});

describe('projectDocumentDrop', () => {
  const roots = flattenDocumentTree(
    [item('root-a', null, 'a'), item('root-b', null, 'b'), item('root-c', null, 'c')],
    new Set(),
  );
  const nested = flattenDocumentTree(
    [item('root-a', null, 'a'), item('child-a', 'root-a', 'a'), item('root-b', null, 'b')],
    new Set(),
  );

  interface DropCase {
    readonly name: string;
    readonly items: readonly DocumentTreeNode[];
    readonly activeId: string;
    readonly overId: string;
    readonly horizontalOffset: number;
    readonly expected: { targetParentId: string | null; beforeDocumentId: string | null } | null;
  }

  const dropCases: DropCase[] = [
    {
      name: 'projects a drag before a root sibling',
      items: roots,
      activeId: 'root-c',
      overId: 'root-b',
      horizontalOffset: 0,
      expected: { targetParentId: null, beforeDocumentId: 'root-b' },
    },
    {
      name: 'projects indentation under the previous sibling',
      items: roots,
      activeId: 'root-c',
      overId: 'root-b',
      horizontalOffset: 18,
      expected: { targetParentId: 'root-a', beforeDocumentId: null },
    },
    {
      name: 'indents the last of two roots without changing the hovered row',
      items: roots.slice(0, 2),
      activeId: 'root-b',
      overId: 'root-b',
      horizontalOffset: 18,
      expected: { targetParentId: 'root-a', beforeDocumentId: null },
    },
    {
      name: 'outdents on the same row while keeping the next root sibling after it',
      items: nested,
      activeId: 'child-a',
      overId: 'child-a',
      horizontalOffset: -18,
      expected: { targetParentId: null, beforeDocumentId: 'root-b' },
    },
    {
      name: 'rejects a drop that keeps the hovered row unchanged',
      items: roots,
      activeId: 'root-b',
      overId: 'root-b',
      horizontalOffset: 0,
      expected: null,
    },
    {
      name: 'rejects an indent of the first root onto its own row',
      items: roots,
      activeId: 'root-a',
      overId: 'root-a',
      horizontalOffset: 18,
      expected: null,
    },
    {
      name: 'projects an outdent back to the root',
      items: nested,
      activeId: 'child-a',
      overId: 'root-b',
      horizontalOffset: -18,
      expected: { targetParentId: null, beforeDocumentId: null },
    },
    {
      name: 'rejects an attempted drop onto the dragged node descendant',
      items: nested,
      activeId: 'root-a',
      overId: 'child-a',
      horizontalOffset: 18,
      expected: null,
    },
  ];

  it.each(dropCases)('$name', ({ items, activeId, overId, horizontalOffset, expected }) => {
    expect(projectDocumentDrop({ items, activeId, overId, horizontalOffset, indentationWidth: 18 })).toEqual(expected);
  });
});
