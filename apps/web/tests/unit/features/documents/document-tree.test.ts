import { describe, expect, it, vi } from 'vitest';
import type { DocumentTreeItem } from '../../../../src/features/documents/document-contract';
import { documentPaths, orderDocumentTreeSiblings } from '../../../../src/features/documents/document-tree';

function page(id: string, parentId: string | null): DocumentTreeItem {
  return { id, parentId, title: id, sortOrder: '0' };
}

describe('documentPaths', () => {
  it('labels each page once in a reversed 10,000-level tree', () => {
    const pages = Array.from({ length: 10_000 }, (_, index) => page(String(index), index ? String(index - 1) : null));
    const label = vi.fn((item: DocumentTreeItem) => item.title);
    const paths = documentPaths(pages.reverse(), label);
    expect(label).toHaveBeenCalledTimes(10_000);
    expect(paths.get('0')?.parentPath).toBe('');
    expect(paths.get('9999')?.depth).toBe(9999);
    expect(paths.get('9999')?.path).toBe(
      pages
        .reverse()
        .map(item => item.title)
        .join(' / '),
    );
  });

  it('keeps local paths below a missing parent, orders siblings and visits cycles only once', () => {
    const paths = documentPaths(
      [page('b', 'a'), page('a', 'outside'), page('d', 'c'), page('c', 'd'), page('root', null)],
      item => item.title.toUpperCase(),
      orderDocumentTreeSiblings,
    );
    expect([...paths.keys()]).toEqual(['a', 'b', 'root', 'c', 'd']);
    expect(paths.get('b')).toMatchObject({ depth: 1, parentPath: 'A', path: 'A / B' });
    expect(paths.get('d')?.path).toBe('C / D');
  });
});
