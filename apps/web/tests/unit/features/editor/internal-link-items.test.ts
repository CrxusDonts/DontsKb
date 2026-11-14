import { describe, expect, it } from 'vitest';

import {
  createInternalLinkItems,
  filterInternalLinkItems,
} from '../../../../src/features/editor/menus/internal-link-items';

const treeItems = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    workspaceId: 'workspace-1',
    title: 'Architecture Notes',
    parentId: null,
    sortOrder: 'a',
    revision: 1,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    workspaceId: 'workspace-1',
    title: '架构设计',
    parentId: null,
    sortOrder: 'b',
    revision: 1,
  },
] as const;

describe('internal link items', () => {
  it('maps the real document tree to link targets without inventing block ids', () => {
    expect(createInternalLinkItems(treeItems)).toEqual([
      {
        documentId: '11111111-1111-4111-8111-111111111111',
        label: 'Architecture Notes',
      },
      {
        documentId: '22222222-2222-4222-8222-222222222222',
        label: '架构设计',
      },
    ]);
  });

  it('normalizes NFKC and case before fuzzy matching English and Chinese labels', () => {
    const items = createInternalLinkItems(treeItems);

    expect(filterInternalLinkItems(items, 'ＡRCnote')).toEqual([items[0]]);
    expect(filterInternalLinkItems(items, '架设')).toEqual([items[1]]);
    expect(filterInternalLinkItems(items, 'missing')).toEqual([]);
  });
});
