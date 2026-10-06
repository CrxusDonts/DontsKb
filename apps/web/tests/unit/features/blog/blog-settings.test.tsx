import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { BlogSettings } from '../../../../src/features/blog/blog-settings';

const api = vi.hoisted(() => ({ GET: vi.fn(), PUT: vi.fn(), POST: vi.fn() }));
const confirmation = vi.hoisted(() => vi.fn());
vi.mock('../../../../src/app/providers', () => ({ useApiClient: () => api }));
vi.mock('../../../../src/ui/confirm-action', () => ({ confirmAction: confirmation }));
vi.mock('@tanstack/react-router', () => ({ useBlocker: () => undefined }));
vi.mock('../../../../src/features/assets/asset-content', () => ({
  useProtectedImage: () => ({ url: undefined, error: undefined, retry: vi.fn(), onError: vi.fn() }),
}));
const about = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      attrs: { blockId: 'retained-block' },
      content: [{ type: 'text', text: '保留正文格式', marks: [{ type: 'bold' }] }],
    },
  ],
};
const draft = {
  name: '我的博客',
  tagline: '记录与思考',
  role: '开发者',
  introduction: '首页介绍',
  about,
  avatarAssetId: null,
  links: [{ label: 'GitHub', url: 'https://github.com/example' }],
};
const post = {
  id: '11111111-1111-4111-8111-111111111111',
  sourceDocumentId: '22222222-2222-4222-8222-222222222222',
  metadata: { title: '已发布文章' },
  revision: 3,
  currentVersion: 1,
  status: 'published',
  slug: 'published',
};
beforeEach(() => {
  sessionStorage.clear();
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  confirmation.mockReset().mockResolvedValue(false);
  api.GET.mockReset().mockImplementation(async (path: string) => ({
    data: path.endsWith('/site') ? { origin: 'https://blog.example.test', site: { revision: 2, draft } } : [post],
  }));
  api.PUT.mockReset().mockResolvedValue({ data: { revision: 3 } });
  api.POST.mockReset().mockResolvedValue({ data: {} });
});

it('edits links as fields and saves their values without publishing or rewriting untouched About blocks', async () => {
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  fireEvent.click(screen.getByRole('button', { name: '添加链接' }));
  fireEvent.change(screen.getByLabelText('链接 2 名称'), { target: { value: '我的项目' } });
  fireEvent.change(screen.getByLabelText('链接 2 网址'), { target: { value: 'https://example.test/project' } });
  fireEvent.click(screen.getByRole('button', { name: '移除链接 1' }));
  fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  await waitFor(() =>
    expect(api.PUT).toHaveBeenCalledWith('/api/v1/blog/site', {
      body: {
        baseRevision: 2,
        draft: { ...draft, links: [{ label: '我的项目', url: 'https://example.test/project' }] },
      },
    }),
  );
  expect(api.POST).not.toHaveBeenCalled();
});

it('keeps local edits when the shared reload confirmation is cancelled', async () => {
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  fireEvent.change(screen.getByLabelText('站点名称'), { target: { value: '未保存名称' } });
  const previousReads = api.GET.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: '重新读取' }));
  await waitFor(() => expect(confirmation).toHaveBeenCalled());
  expect(screen.getByLabelText('站点名称')).toHaveValue('未保存名称');
  expect(api.GET).toHaveBeenCalledTimes(previousReads);
});

it('uses the shared withdrawal confirmation and writes only after approval', async () => {
  render(<BlogSettings />);
  await screen.findByText('已发布文章');
  fireEvent.click(screen.getByRole('button', { name: '撤回' }));
  await waitFor(() =>
    expect(confirmation).toHaveBeenCalledWith(
      expect.stringContaining('已发布文章'),
      expect.objectContaining({ title: '撤回文章？', confirmLabel: '撤回文章' }),
    ),
  );
  expect(api.POST).not.toHaveBeenCalled();
  confirmation.mockResolvedValueOnce(true);
  await waitFor(() => expect(screen.getByRole('button', { name: '撤回' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '撤回' }));
  await waitFor(() =>
    expect(api.POST).toHaveBeenCalledWith(
      '/api/v1/blog/posts/{id}/withdrawals',
      expect.objectContaining({
        params: { path: { id: post.id } },
        body: { baseRevision: 3, operationId: expect.any(String) },
      }),
    ),
  );
});

it('allows an unknown publication to be retried with the same operation even when initial settings reads fail', async () => {
  const pending = {
    previewId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    operationId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  };
  sessionStorage.setItem('dontskb:blog-operation:unavailable:site', JSON.stringify(pending));
  api.GET.mockRejectedValue(new Error('unavailable'));
  api.POST.mockResolvedValue({ data: { revision: 3 } });
  render(<BlogSettings />);
  await screen.findByText('无法读取博客配置，请重试。');
  fireEvent.click(screen.getByRole('button', { name: '重试并确认站点发布结果' }));
  await waitFor(() => expect(api.POST).toHaveBeenCalledWith('/api/v1/blog/publications', { body: pending }));
  await screen.findByText('站点资料已发布。');
});
