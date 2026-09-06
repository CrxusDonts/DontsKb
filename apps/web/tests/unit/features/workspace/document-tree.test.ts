import { describe, expect, it } from 'vitest';

import {
  flattenDocumentTree,
  projectDocumentDrop,
  type DocumentTreeItem,
} from '../../../../src/features/workspace/document-tree';

function item(
  id: string,
  parentId: string | null,
  sortOrder: string,
  title = id,
): DocumentTreeItem {
  return {
    id,
    workspaceId: 'workspace-1',
    title,
    parentId,
    sortOrder,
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

  it('keeps a collapsed parent visible while omitting all of its descendants', () => {
    expect(flattenDocumentTree(tree, new Set(['root-a'])).map(({ id, depth }) => ({ id, depth }))).toEqual([
      { id: 'root-a', depth: 0 },
      { id: 'root-b', depth: 0 },
    ]);
  });
});

describe('projectDocumentDrop', () => {
  const roots = flattenDocumentTree([
    item('root-a', null, 'a'),
    item('root-b', null, 'b'),
    item('root-c', null, 'c'),
  ], new Set());

  it('projects a drag before a root sibling', () => {
    expect(projectDocumentDrop({
      items: roots,
      activeId: 'root-c',
      overId: 'root-b',
      horizontalOffset: 0,
      indentationWidth: 18,
    })).toEqual({ targetParentId: null, beforeDocumentId: 'root-b' });
  });

  it('projects indentation under the previous sibling', () => {
    expect(projectDocumentDrop({
      items: roots,
      activeId: 'root-c',
      overId: 'root-b',
      horizontalOffset: 18,
      indentationWidth: 18,
    })).toEqual({ targetParentId: 'root-a', beforeDocumentId: null });
  });

  it('indents the last of two roots without changing the hovered row', () => {
    expect(projectDocumentDrop({
      items: roots.slice(0, 2),
      activeId: 'root-b',
      overId: 'root-b',
      horizontalOffset: 18,
      indentationWidth: 18,
    })).toEqual({ targetParentId: 'root-a', beforeDocumentId: null });
  });

  it('outdents on the same row while keeping the next root sibling after it', () => {
    const nested = flattenDocumentTree([
      item('root-a', null, 'a'),
      item('child-a', 'root-a', 'a'),
      item('root-b', null, 'b'),
    ], new Set());

    expect(projectDocumentDrop({
      items: nested,
      activeId: 'child-a',
      overId: 'child-a',
      horizontalOffset: -18,
      indentationWidth: 18,
    })).toEqual({ targetParentId: null, beforeDocumentId: 'root-b' });
  });

  it('rejects drops that keep both the parent and sibling position unchanged', () => {
    expect(projectDocumentDrop({
      items: roots,
      activeId: 'root-b',
      overId: 'root-b',
      horizontalOffset: 0,
      indentationWidth: 18,
    })).toBeNull();
    expect(projectDocumentDrop({
      items: roots,
      activeId: 'root-a',
      overId: 'root-a',
      horizontalOffset: 18,
      indentationWidth: 18,
    })).toBeNull();
  });

  it('projects an outdent back to the root', () => {
    const nested = flattenDocumentTree([
      item('root-a', null, 'a'),
      item('child-a', 'root-a', 'a'),
      item('root-b', null, 'b'),
    ], new Set());

    expect(projectDocumentDrop({
      items: nested,
      activeId: 'child-a',
      overId: 'root-b',
      horizontalOffset: -18,
      indentationWidth: 18,
    })).toEqual({ targetParentId: null, beforeDocumentId: null });
  });

  it('rejects an attempted drop onto the dragged node descendant', () => {
    const nested = flattenDocumentTree([
      item('root-a', null, 'a'),
      item('child-a', 'root-a', 'a'),
      item('root-b', null, 'b'),
    ], new Set());

    expect(projectDocumentDrop({
      items: nested,
      activeId: 'root-a',
      overId: 'child-a',
      horizontalOffset: 18,
      indentationWidth: 18,
    })).toBeNull();
  });
});
