// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { collectDocumentAncestors } from '../../../../src/features/documents/document-contract';
import type { DocumentApi } from '../../../../src/features/documents/use-document';
import { DocumentBreadcrumbs } from '../../../../src/features/workspace/navigation/document-breadcrumbs';
import type { DocumentTreeItem } from '../../../../src/features/workspace/tree/document-tree';

const item = (id: string, parentId: string | null): DocumentTreeItem => ({
  id,
  parentId,
  title: id,
  ownerId: 'w',
  revision: 1,
  sortOrder: 'a',
});
describe('document ancestors', () => {
  it('returns the actual path from root to parent', () => {
    expect(
      collectDocumentAncestors([item('root', null), item('parent', 'root'), item('child', 'parent')], 'child').map(
        x => x.id,
      ),
    ).toEqual(['root', 'parent']);
  });
  it('handles missing parents and cycles without duplicating the current page', () => {
    expect(collectDocumentAncestors([item('child', 'missing')], 'child')).toEqual([]);
    expect(
      collectDocumentAncestors([item('child', 'parent'), item('parent', 'child')], 'child').map(x => x.id),
    ).toEqual(['parent']);
  });

  it('renders server-shaped tree items without workspaceId or ownerId when accountScope is set', async () => {
    const onOpen = vi.fn();
    const api = {
      listDocumentTree: vi.fn(async () => [
        { id: 'root', parentId: null, title: 'Root Page', revision: 1, sortOrder: 'a' },
        { id: 'parent', parentId: 'root', title: 'Parent Page', revision: 1, sortOrder: 'b' },
        { id: 'child', parentId: 'parent', title: 'Child Page', revision: 1, sortOrder: 'c' },
      ]),
    } as unknown as DocumentApi;
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(DocumentBreadcrumbs, {
          currentId: 'child',
          workspaceId: 'account-user-1',
          api,
          onOpen,
        }),
      ),
    );
    expect(await screen.findByRole('navigation', { name: '当前位置' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Root Page' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Parent Page' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Child Page' })).not.toBeInTheDocument();
  });
});
