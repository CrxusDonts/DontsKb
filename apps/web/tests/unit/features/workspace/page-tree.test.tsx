import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { PageTree } from '../../../../src/features/workspace/tree/page-tree';

it('offers one global create entry even when a page is selected', async () => {
  const create = vi.fn();
  const user = userEvent.setup();
  render(<PageTree currentDocumentId="parent" onCreatePage={create} />);
  await user.click(screen.getByRole('button', { name: '新建页面' }));
  expect(screen.queryByRole('button', { name: '新建子页面' })).not.toBeInTheDocument();
  expect(create.mock.calls).toEqual([[null]]);
});

it('does not offer child creation without a selected page and disables creation while busy', () => {
  render(<PageTree onCreatePage={vi.fn()} createPageBusy />);
  expect(screen.queryByRole('button', { name: '新建子页面' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '新建页面' })).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('正在创建页面…');
});

it('marks all-docs link active when viewing all documents and delegates navigation', async () => {
  const onNavigateAllDocs = vi.fn(event => event.preventDefault());
  const user = userEvent.setup();
  render(<PageTree allDocsHref="/all-docs" isAllDocs onNavigateAllDocs={onNavigateAllDocs} />);
  const link = screen.getByRole('link', { name: '全部文档' });
  expect(link).toHaveAttribute('aria-current', 'page');
  await user.click(link);
  expect(onNavigateAllDocs).toHaveBeenCalledOnce();
});

it('shows creation failures beside enabled retry entry points', () => {
  render(<PageTree currentDocumentId="parent" onCreatePage={vi.fn()} createPageError="创建页面失败，请重试。" />);
  expect(screen.getByRole('alert')).toHaveTextContent('创建页面失败，请重试。');
  expect(screen.getByRole('button', { name: '新建页面' })).toBeEnabled();
});
