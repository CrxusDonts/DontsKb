import type { EditorDocument } from '@dontskb/editor';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { ReferenceTargets } from '../../../../src/features/documents/references/document-references';
import { ReferencesPanel } from '../../../../src/features/documents/references/references-panel';

it('groups mixed links using current titles and locates the current page without leaving it', async () => {
  const targetId = '11111111-1111-4111-8111-111111111111';
  const content: EditorDocument = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: 'first' },
        content: [
          {
            type: 'text',
            text: '普通链接的上下文',
            marks: [{ type: 'link', attrs: { href: `/documents/${targetId}` } }],
          },
        ],
      },
      {
        type: 'paragraph',
        attrs: { blockId: 'second' },
        content: [
          { type: 'internalLink', attrs: { targetDocumentId: targetId, targetBlockId: null, label: '过期标题' } },
        ],
      },
      {
        type: 'paragraph',
        attrs: { blockId: 'foreign' },
        content: [
          {
            type: 'internalLink',
            attrs: {
              targetDocumentId: '22222222-2222-4222-8222-222222222222',
              targetBlockId: null,
              label: '不可访问页面',
            },
          },
        ],
      },
    ],
  };
  const targets: ReferenceTargets = {
    items: [{ id: targetId, title: '当前标题', workspaceId: 'workspace', parentId: null, sortOrder: 'a', revision: 1 }],
    isPending: false,
    error: null,
    retry: vi.fn(),
  };
  const open = vi.fn();
  const { rerender } = render(
    <ReferencesPanel documentId="current" content={content} targets={targets} onOpenDocument={open} />,
  );
  expect(screen.getByText('本页引用了 1 个页面')).toBeVisible();
  expect(screen.queryByText('不可访问页面')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: '当前标题' }));
  expect(open).toHaveBeenLastCalledWith(targetId);
  await userEvent.click(screen.getByRole('button', { name: '展开 2 处引用' }));
  await userEvent.click(screen.getByRole('button', { name: '定位引用 2' }));
  expect(open).toHaveBeenLastCalledWith('current', 'second');
  rerender(
    <ReferencesPanel
      documentId="current"
      content={{ type: 'doc', content: [] }}
      targets={targets}
      onOpenDocument={open}
    />,
  );
  expect(screen.getByText('此页还没有引用其他页面。')).toBeVisible();
  rerender(<ReferencesPanel documentId="current" content={content} targets={{ ...targets, isPending: true }} />);
  expect(screen.getByRole('status')).toHaveTextContent('正在加载引用');
  expect(screen.queryByText('此页还没有引用其他页面。')).toBeNull();
});
