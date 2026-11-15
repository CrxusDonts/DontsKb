import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PublicationResult } from '../../../../src/features/blog/publication-result';

it('offers the published page immediately after the publication receipt without a build request', () => {
  render(<PublicationResult url="/blog/writer/hello" isUpdate={false} />);
  expect(screen.getByRole('link', { name: '查看博客页面' })).toHaveAttribute('href', '/blog/writer/hello');
  expect(screen.getByText('文章公开版本已确认')).toBeVisible();
  expect(screen.queryByLabelText('博客页面上线状态')).not.toBeInTheDocument();
});

it('offers an updated page immediately without a deployment polling state', () => {
  render(<PublicationResult url="/blog/writer/hello" isUpdate />);
  expect(screen.getByRole('link', { name: '查看博客页面' })).toHaveAttribute('target', '_blank');
  expect(screen.getByText('文章更新已确认')).toBeVisible();
  expect(screen.queryByText(/页面正在生成/)).not.toBeInTheDocument();
});
