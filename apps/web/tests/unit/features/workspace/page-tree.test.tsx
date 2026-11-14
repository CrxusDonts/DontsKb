import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { PageTree } from '../../../../src/features/workspace/tree/page-tree';

it('offers one global create entry even when a page is selected', async () => {
  const create = vi.fn();
  const user = userEvent.setup();
  render(<PageTree currentDocumentId="parent" onCollapse={vi.fn()} onCreatePage={create} />);
  await user.click(screen.getByRole('button', { name: '新建文章' }));
  expect(screen.queryByRole('button', { name: '新建子页面' })).not.toBeInTheDocument();
  expect(create.mock.calls).toEqual([[null]]);
});

it('does not offer child creation without a selected page and disables creation while busy', () => {
  render(<PageTree onCollapse={vi.fn()} onCreatePage={vi.fn()} createPageBusy />);
  expect(screen.queryByRole('button', { name: '新建子页面' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '新建文章' })).toBeDisabled();
});

it('collapses and expands the workspace list instead of leaving an inert toggle', async () => {
  const user = userEvent.setup();
  render(<PageTree onCollapse={vi.fn()} />);
  const toggle = screen.getByRole('button', { name: '折叠工作区页面' });
  await user.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('tree', { name: '工作区页面' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '展开工作区页面' }));
  expect(screen.getByRole('tree', { name: '工作区页面' })).toBeVisible();
});

it('shows creation failures beside enabled retry entry points', () => {
  render(
    <PageTree
      currentDocumentId="parent"
      onCollapse={vi.fn()}
      onCreatePage={vi.fn()}
      createPageError="创建页面失败，请重试。"
    />,
  );
  expect(screen.getByRole('alert')).toHaveTextContent('创建页面失败，请重试。');
  expect(screen.getByRole('button', { name: '新建文章' })).toBeEnabled();
});
