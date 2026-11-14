// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { documentAncestors } from '../../../../src/features/workspace/navigation/document-breadcrumbs';
import type { DocumentTreeItem } from '../../../../src/features/workspace/tree/document-tree';
const item = (id: string, parentId: string | null): DocumentTreeItem => ({
  id,
  parentId,
  title: id,
  workspaceId: 'w',
  revision: 1,
  sortOrder: 'a',
});
describe('document ancestors', () => {
  it('returns the actual path from root to parent', () => {
    expect(
      documentAncestors([item('root', null), item('parent', 'root'), item('child', 'parent')], 'child').map(x => x.id),
    ).toEqual(['root', 'parent']);
  });
  it('handles missing parents and cycles without duplicating the current page', () => {
    expect(documentAncestors([item('child', 'missing')], 'child')).toEqual([]);
    expect(documentAncestors([item('child', 'parent'), item('parent', 'child')], 'child').map(x => x.id)).toEqual([
      'parent',
    ]);
  });
});
