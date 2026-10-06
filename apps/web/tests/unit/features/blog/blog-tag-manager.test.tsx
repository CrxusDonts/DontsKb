import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { BlogTagManager } from '../../../../src/features/blog/blog-tag-manager';
import { collectBlogTags } from '../../../../src/features/blog/blog-tags';
import type { BlogPostRecord } from '../../../../src/features/blog/blog-api';
const client = vi.hoisted(() => ({ POST: vi.fn(), GET: vi.fn() }));
vi.mock('../../../../src/app/providers', () => ({ useApiClient: () => client }));
vi.mock('../../../../src/ui/dialog', () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div role="dialog">{children}</div> : null,
}));
function post(id: string, tags: { name: string; slug: string }[], revision = 3): BlogPostRecord {
  return {
    id,
    sourceDocumentId: `${id}-source`,
    revision,
    status: 'published',
    currentVersion: 1,
    slug: id,
    publishedAt: null,
    updatedAt: null,
    metadata: {
      title: `文章${id}`,
      slug: id,
      summary: '',
      tags,
      pinned: false,
      coverAssetId: null,
      downloadAssetIds: [],
    },
  };
}
const posts = [
  post('one', [
    { name: 'AI', slug: 'ai' },
    { name: '写作', slug: 'writing' },
  ]),
  post('two', [{ name: '人工智能', slug: 'ai' }]),
  post('three', [{ name: '写作', slug: 'writing' }]),
];
beforeEach(() => {
  client.POST.mockReset();
  client.GET.mockReset();
});
it('groups by stable slug, counts distinct articles and exposes inconsistent display names', () => {
  const tags = collectBlogTags(posts);
  expect(tags).toHaveLength(2);
  expect(tags.find(value => value.tag.slug === 'ai')).toMatchObject({ names: ['AI', '人工智能'] });
  expect(tags.find(value => value.tag.slug === 'ai')?.posts.map(value => value.id)).toEqual(['one', 'two']);
});
it('searches tags and shows associated article sources', () => {
  render(<BlogTagManager posts={posts} onPostsChange={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('搜索标签'), { target: { value: '人工智能' } });
  expect(screen.getByRole('button', { name: '重命名 AI' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '重命名 写作' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '关联文章 AI' }));
  expect(screen.getByRole('link', { name: '文章one' })).toHaveAttribute('href', '/documents/one-source');
});
it('reviews the exact rename scope and updates drafts without publishing or changing the tag URL', async () => {
  const onPostsChange = vi.fn();
  const changed = posts.slice(0, 2).map(value => ({
    ...value,
    revision: value.revision + 1,
    metadata: {
      ...value.metadata,
      tags: value.metadata.tags.map(tag => (tag.slug === 'ai' ? { ...tag, name: '智能工具' } : tag)),
    },
  }));
  client.POST.mockResolvedValue({ data: changed });
  render(<BlogTagManager posts={posts} onPostsChange={onPostsChange} />);
  fireEvent.click(screen.getByRole('button', { name: '重命名 AI' }));
  fireEvent.change(screen.getByLabelText('标签名称'), { target: { value: '智能工具' } });
  expect(client.POST).not.toHaveBeenCalled();
  expect(screen.getByText(/2 篇文章的发布草稿/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '确认修改草稿' }));
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith('/api/v1/blog/tags/changes', {
      body: {
        slug: 'ai',
        replacement: { name: '智能工具', slug: 'ai' },
        posts: [
          { id: 'one', baseRevision: 3 },
          { id: 'two', baseRevision: 3 },
        ],
      },
    }),
  );
  expect(onPostsChange).toHaveBeenCalledWith([...changed, posts[2]]);
  await screen.findByText(/已更新 2 篇文章的发布草稿/);
  expect(client.POST.mock.calls).toHaveLength(1);
});
it('merges into an existing canonical tag and previews removal without publishing', async () => {
  client.POST.mockResolvedValue({ data: posts.slice(0, 2) });
  render(<BlogTagManager posts={posts} onPostsChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '合并 AI' }));
  fireEvent.click(screen.getByRole('combobox', { name: '合并到' }));
  fireEvent.click(await screen.findByRole('option', { name: '写作' }));
  fireEvent.click(screen.getByRole('button', { name: '确认修改草稿' }));
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(
      '/api/v1/blog/tags/changes',
      expect.objectContaining({ body: expect.objectContaining({ replacement: { name: '写作', slug: 'writing' } }) }),
    ),
  );
});
it('a conflict retains inputs, reports failure and offers a fresh read instead of claiming success', async () => {
  client.POST.mockResolvedValue({ error: { detail: '文章资料已变化' }, response: new Response('', { status: 409 }) });
  render(<BlogTagManager posts={posts} onPostsChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '重命名 AI' }));
  fireEvent.change(screen.getByLabelText('标签名称'), { target: { value: '保留输入' } });
  fireEvent.click(screen.getByRole('button', { name: '确认修改草稿' }));
  await screen.findByRole('alert');
  expect(screen.getByLabelText('标签名称')).toHaveValue('保留输入');
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: '重新读取标签' })).toBeEnabled();
  expect(screen.queryByText(/已更新/)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '确认修改草稿' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '确认修改草稿' }));
  expect(client.POST).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(screen.getByRole('button', { name: '重命名 AI' }));
  fireEvent.change(screen.getByLabelText('标签名称'), { target: { value: '保留输入' } });
  expect(screen.getByRole('button', { name: '确认修改草稿' })).toBeDisabled();
  client.GET.mockResolvedValue({ data: posts });
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '重新读取标签' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '确认修改草稿' })).toBeEnabled());
});
it('removal requires review and sends null replacement only for affected articles', async () => {
  client.POST.mockResolvedValue({ data: posts.slice(0, 2) });
  render(<BlogTagManager posts={posts} onPostsChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '移除 AI' }));
  expect(client.POST).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '确认修改草稿' }));
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(
      '/api/v1/blog/tags/changes',
      expect.objectContaining({ body: expect.objectContaining({ replacement: null }) }),
    ),
  );
});
it('blocks editing while another publication result is unknown', () => {
  render(<BlogTagManager posts={posts} onPostsChange={vi.fn()} blocked />);
  expect(screen.getByRole('button', { name: '重命名 AI' })).toBeDisabled();
});

it('an uncertain response requires a successful refresh even when the first reload fails', async () => {
  client.POST.mockRejectedValue(new Error('连接中断'));
  client.GET.mockRejectedValueOnce(new Error('仍然无法读取')).mockResolvedValueOnce({ data: posts });
  render(<BlogTagManager posts={posts} onPostsChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '移除 AI' }));
  fireEvent.click(screen.getByRole('button', { name: '确认修改草稿' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('button', { name: '确认修改草稿' })).toBeDisabled();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '重新读取标签' }));
  await screen.findByText('仍然无法读取');
  expect(screen.getByRole('button', { name: '确认修改草稿' })).toBeDisabled();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '重新读取标签' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '确认修改草稿' })).toBeEnabled());
  expect(client.POST).toHaveBeenCalledTimes(1);
});
