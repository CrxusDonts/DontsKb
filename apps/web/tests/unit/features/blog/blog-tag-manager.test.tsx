import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { BlogPostRecord } from '../../../../src/features/blog/blog-api';
import { BlogTagManager } from '../../../../src/features/blog/blog-tag-manager';
import { collectBlogTags } from '../../../../src/features/blog/blog-tags';

const success = <T,>(data: T) => ({
  data: { code: 'success' as const, desc: '成功', data },
  response: new Response(null, { status: 200 }),
});
const client = vi.hoisted(() => ({ POST: vi.fn(), GET: vi.fn() }));
vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => client }));

function post(id: string, tags: { name: string; slug: string }[], revision = 3): BlogPostRecord {
  return {
    id,
    ownerId: 'owner',
    siteId: 'site',
    sourceDocumentId: `${id}-source`,
    revision,
    status: 'published',
    currentVersionId: 'version',
    fixedSlug: id,
    slug: id,
    publishedAt: null,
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
function readFixture(path: string, options?: { params: { query: { tag?: string; q?: string } } }) {
  const query = options?.params.query;
  const data = path.endsWith('/tags')
    ? collectBlogTags(posts)
        .filter(group => [group.tag.slug, ...group.names].some(value => value.includes(query?.q ?? '')))
        .map(group => ({ ...group.tag, names: group.names, count: group.posts.length }))
    : posts.filter(post => !query?.tag || post.metadata.tags.some(tag => tag.slug === query.tag));
  return Promise.resolve(success({ items: data, total: data.length, page: 1, pageSize: 50 }));
}
beforeEach(() => {
  client.POST.mockReset();
  client.GET.mockReset().mockImplementation(readFixture);
});
it('groups by stable slug, counts distinct articles and exposes inconsistent display names', () => {
  const tags = collectBlogTags(posts);
  expect(tags).toHaveLength(2);
  expect(tags.find(value => value.tag.slug === 'ai')).toMatchObject({ names: ['AI', '人工智能'] });
  expect(tags.find(value => value.tag.slug === 'ai')?.posts.map(value => value.id)).toEqual(['one', 'two']);
});
it('searches tags and shows associated article sources', async () => {
  render(<BlogTagManager onPostsChange={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('搜索标签'), { target: { value: '人工智能' } });
  expect(await screen.findByRole('button', { name: '重命名 AI' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '重命名 写作' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '关联文章 AI' }));
  expect(await screen.findByRole('link', { name: '文章one' })).toHaveAttribute('href', '/documents/one-source');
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
  client.POST.mockResolvedValue(success(changed));
  render(<BlogTagManager onPostsChange={onPostsChange} />);
  fireEvent.click(await screen.findByRole('button', { name: '重命名 AI' }));
  fireEvent.change(screen.getByLabelText('标签名称'), { target: { value: '智能工具' } });
  expect(client.POST).not.toHaveBeenCalled();
  expect(await screen.findByText(/2 篇文章的发布草稿/)).toBeInTheDocument();
  await screen.findByRole('link', { name: '文章one' });
  fireEvent.click(screen.getByRole('button', { name: '确认修改草稿' }));
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith('/api/v1/publishing/tags/changes', {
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
  expect(onPostsChange).toHaveBeenCalledWith(changed);
  await screen.findByText(/已更新 2 篇文章的发布草稿/);
  expect(client.POST.mock.calls).toHaveLength(1);
});
it('merges into an existing canonical tag and previews removal without publishing', async () => {
  client.POST.mockResolvedValue(success(posts.slice(0, 2)));
  render(<BlogTagManager onPostsChange={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: '合并 AI' }));
  await screen.findByRole('link', { name: '文章one' });
  await waitFor(() => expect(screen.getByRole('combobox', { name: '合并到' })).toBeEnabled());
  fireEvent.click(screen.getByRole('combobox', { name: '合并到' }));
  fireEvent.click(await screen.findByRole('option', { name: '写作' }));
  await screen.findByRole('link', { name: '文章one' });
  fireEvent.click(screen.getByRole('button', { name: '确认修改草稿' }));
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(
      '/api/v1/publishing/tags/changes',
      expect.objectContaining({ body: expect.objectContaining({ replacement: { name: '写作', slug: 'writing' } }) }),
    ),
  );
});
it('a conflict retains inputs, reports failure and offers a fresh read instead of claiming success', async () => {
  client.POST.mockResolvedValue({
    error: { code: 'revision_conflict', desc: '文章资料已变化', data: null },
    response: new Response('', { status: 409 }),
  });
  render(<BlogTagManager onPostsChange={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: '重命名 AI' }));
  fireEvent.change(screen.getByLabelText('标签名称'), { target: { value: '保留输入' } });
  await screen.findByRole('link', { name: '文章one' });
  fireEvent.click(screen.getByRole('button', { name: '确认修改草稿' }));
  await screen.findByRole('alert');
  expect(screen.getByLabelText('标签名称')).toHaveValue('保留输入');
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: '重新读取标签' })).toBeEnabled();
  expect(screen.queryByText(/已更新/)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '确认修改草稿' })).toBeDisabled();
  await screen.findByRole('link', { name: '文章one' });
  fireEvent.click(screen.getByRole('button', { name: '确认修改草稿' }));
  expect(client.POST).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(await screen.findByRole('button', { name: '重命名 AI' }));
  fireEvent.change(screen.getByLabelText('标签名称'), { target: { value: '保留输入' } });
  expect(screen.getByRole('button', { name: '确认修改草稿' })).toBeDisabled();
  client.GET.mockImplementation(readFixture);
  await waitFor(() =>
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: '重新读取标签' })).toBeEnabled(),
  );
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '重新读取标签' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '确认修改草稿' })).toBeEnabled());
});
it('removal requires review and sends null replacement only for affected articles', async () => {
  client.POST.mockResolvedValue(success(posts.slice(0, 2)));
  render(<BlogTagManager onPostsChange={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: '移除 AI' }));
  expect(client.POST).not.toHaveBeenCalled();
  await screen.findByRole('link', { name: '文章one' });
  fireEvent.click(screen.getByRole('button', { name: '确认修改草稿' }));
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(
      '/api/v1/publishing/tags/changes',
      expect.objectContaining({ body: expect.objectContaining({ replacement: null }) }),
    ),
  );
});
it('blocks editing while another publication result is unknown', async () => {
  render(<BlogTagManager onPostsChange={vi.fn()} blocked />);
  expect(await screen.findByRole('button', { name: '重命名 AI' })).toBeDisabled();
});

it('an uncertain response requires a successful refresh even when the first reload fails', async () => {
  client.POST.mockRejectedValue(new Error('连接中断'));
  render(<BlogTagManager onPostsChange={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: '移除 AI' }));
  await screen.findByRole('link', { name: '文章one' });
  fireEvent.click(screen.getByRole('button', { name: '确认修改草稿' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('button', { name: '确认修改草稿' })).toBeDisabled();
  client.GET.mockRejectedValueOnce(new Error('仍然无法读取'));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '重新读取标签' }));
  await screen.findByText('仍然无法读取');
  expect(screen.getByRole('button', { name: '确认修改草稿' })).toBeDisabled();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '重新读取标签' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '确认修改草稿' })).toBeEnabled());
  expect(client.POST).toHaveBeenCalledTimes(1);
});

it('focuses rename after loading, ignores composing Escape, then restores the editing trigger', async () => {
  const user = userEvent.setup();
  render(<BlogTagManager onPostsChange={vi.fn()} />);
  const trigger = await screen.findByRole('button', { name: '重命名 AI' });
  await user.click(trigger);
  const dialog = screen.getByRole('dialog', { name: '重命名标签 · AI' });
  const input = within(dialog).getByRole('textbox', { name: '标签名称' });
  await waitFor(() => expect(input).toBeEnabled());
  expect(input).toHaveFocus();
  fireEvent.compositionStart(input);
  fireEvent.keyDown(input, { key: 'Escape', keyCode: 229, isComposing: true });
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 229, isComposing: true });
  expect(dialog).toBeVisible();
  expect(client.POST).not.toHaveBeenCalled();
  fireEvent.compositionEnd(input);
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(trigger).toHaveFocus();
});

it('shows pending tag reads and lets another tag open while the previous associations are pending', async () => {
  let finishCatalog!: () => void;
  let finishFirstTag!: () => void;
  client.GET.mockImplementation((path, options) => {
    if (path.endsWith('/tags'))
      return new Promise(resolve => {
        finishCatalog = () => resolve(readFixture(path, options));
      });
    if (options.params.query.tag === 'ai')
      return new Promise(resolve => {
        finishFirstTag = () => resolve(readFixture(path, options));
      });
    return readFixture(path, options);
  });
  render(<BlogTagManager onPostsChange={vi.fn()} />);
  expect(screen.getByText('正在读取标签…')).toBeInTheDocument();
  expect(screen.queryByText(/在这里统一管理/)).not.toBeInTheDocument();
  await act(async () => finishCatalog());
  fireEvent.click(screen.getByRole('button', { name: '关联文章 AI' }));
  expect(screen.getByText('正在读取关联文章…')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '关闭标签管理' }));
  fireEvent.click(screen.getByRole('button', { name: '关联文章 写作' }));
  expect(await screen.findByRole('link', { name: '文章three' })).toBeVisible();
  await act(async () => finishFirstTag());
  expect(screen.queryByRole('link', { name: '文章two' })).not.toBeInTheDocument();
});

it('keeps already-loaded tags visible with an inline spinner during search and refresh reloads', async () => {
  render(<BlogTagManager onPostsChange={vi.fn()} />);
  expect(await screen.findByRole('button', { name: '重命名 AI' })).toBeVisible();

  let finishSearch!: () => void;
  client.GET.mockImplementationOnce(
    (path, options) =>
      new Promise(resolve => {
        finishSearch = () => resolve(readFixture(path, options));
      }),
  );
  fireEvent.change(screen.getByLabelText('搜索标签'), { target: { value: '不存在的标签' } });
  expect(screen.getByRole('button', { name: '重命名 AI' })).toBeVisible();
  expect(screen.queryByText('正在读取标签…')).not.toBeInTheDocument();
  expect(screen.getByRole('status', { name: '正在读取标签' })).toBeInTheDocument();

  await act(async () => finishSearch());
  expect(await screen.findByText('没有匹配的标签。')).toBeVisible();
});

it('disables the previous merge targets until the active search settles and retries a failed target search', async () => {
  render(<BlogTagManager onPostsChange={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: '合并 AI' }));
  await screen.findByRole('link', { name: '文章one' });
  const target = screen.getByRole('combobox', { name: '合并到' });
  await waitFor(() => expect(target).toBeEnabled());
  let fail!: () => void;
  client.GET.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        fail = () => reject(Error('搜索失败'));
      }),
  );
  fireEvent.change(screen.getByLabelText('搜索目标标签'), { target: { value: '写作' } });
  expect(target).toBeDisabled();
  expect(screen.getByText('正在查找目标标签…')).toBeVisible();
  await act(async () => fail());
  expect(screen.getByRole('alert')).toHaveTextContent('搜索失败');
  fireEvent.click(screen.getByRole('button', { name: '重试查找目标标签' }));
  await waitFor(() => expect(target).toBeEnabled());
  fireEvent.click(target);
  expect(await screen.findByRole('option', { name: '写作' })).toBeVisible();
});

it('retries a failed association read without locking the tag dialog on a slow retry', async () => {
  render(<BlogTagManager onPostsChange={vi.fn()} />);
  const trigger = await screen.findByRole('button', { name: '关联文章 AI' });
  client.GET.mockRejectedValueOnce(Error('读取关联失败'));
  fireEvent.click(trigger);
  expect(await screen.findByRole('alert')).toHaveTextContent('读取关联失败');
  client.GET.mockImplementationOnce(() => new Promise(() => {}));
  fireEvent.click(screen.getByRole('button', { name: '重试读取关联文章' }));
  expect(screen.getByText('正在读取关联文章…')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '关闭标签管理' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
