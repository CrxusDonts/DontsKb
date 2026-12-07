import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { BlogSettings } from '../../../../src/features/blog/blog-settings';

const success = <T,>(data: T) => ({
  data: { code: 'success' as const, desc: '成功', data },
  response: new Response(null, { status: 200 }),
});
const api = vi.hoisted(() => ({ GET: vi.fn(), PUT: vi.fn(), POST: vi.fn() }));
const confirmation = vi.hoisted(() => vi.fn());
const blocker = vi.hoisted(() => vi.fn());
vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => api }));
vi.mock('../../../../src/ui/confirm-action', () => ({ confirmAction: confirmation }));
vi.mock('../../../../src/features/blog/preview-frame', () => ({
  PreviewFrame: ({ onReady }: { onReady: (ready: boolean) => void }) => (
    <button onClick={() => onReady(true)}>模拟站点预览完成</button>
  ),
}));

vi.mock('@tanstack/react-router', () => ({ useBlocker: blocker }));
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
  siteKey: 'alice',
  name: '我的博客',
  tagline: '记录与思考',
  role: '开发者',
  introduction: '首页介绍',
  about,
  avatarAssetId: null,
  links: [{ label: 'GitHub', url: 'https://github.com/example' }],
};
const site = {
  id: 'site',
  ownerId: 'owner',
  revision: 2,
  draft: { ...draft, about: { schemaVersion: 4, editor: about } },
};
const post = {
  ownerId: 'owner',
  siteId: 'site',
  currentVersionId: 'version',
  fixedSlug: 'published',
  id: '11111111-1111-4111-8111-111111111111',
  sourceDocumentId: '22222222-2222-4222-8222-222222222222',
  metadata: {
    title: '已发布文章',
    slug: 'published',
    summary: '',
    tags: [],
    pinned: false,
    coverAssetId: null,
    downloadAssetIds: [],
  },
  revision: 3,
  status: 'published',
  slug: 'published',
};
beforeEach(() => {
  sessionStorage.clear();
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  confirmation.mockReset().mockResolvedValue(false);
  api.GET.mockReset().mockImplementation(async (path: string) =>
    success(
      path.endsWith('/site')
        ? site
        : path.endsWith('/tags')
          ? { items: [], total: 0, page: 1, pageSize: 20 }
          : { items: [post], total: 1, page: 1, pageSize: 20 },
    ),
  );
  api.PUT.mockReset().mockImplementation(async (_path: string, { body }: { body: { draft: typeof site.draft } }) =>
    success({ ...site, draft: body.draft, revision: 3 }),
  );
  api.POST.mockReset().mockImplementation(async (path: string) =>
    success(
      path.endsWith('/previews')
        ? {
            preview: {
              id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              kind: 'site',
              site: site.draft,
              projection: { warnings: [] },
              resources: [],
            },
            html: '<p>保留正文格式</p>',
          }
        : {
            ownerId: post.id,
            revision: 4,
            version: 1,
            status: path.endsWith('/withdrawals') ? 'withdrawn' : 'published',
            url: '/blog/alice',
            publishedAt: null,
          },
    ),
  );
});

it('edits links as fields and saves their values without publishing or rewriting untouched About blocks', async () => {
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  expect(screen.getByLabelText('博客地址标识')).toHaveAttribute('readonly');
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  fireEvent.click(screen.getByRole('button', { name: '添加链接' }));
  fireEvent.change(screen.getByLabelText('链接 2 名称'), { target: { value: '我的项目' } });
  fireEvent.change(screen.getByLabelText('链接 2 网址'), { target: { value: 'https://example.test/project' } });
  fireEvent.click(screen.getByRole('button', { name: '移除链接 1' }));
  fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
  await waitFor(() =>
    expect(api.PUT).toHaveBeenCalledWith('/api/v1/publishing/site', {
      body: {
        baseRevision: 2,
        draft: { ...site.draft, links: [{ label: '我的项目', url: 'https://example.test/project' }] },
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
  await screen.findByRole('tab', { name: '文章管理' });
  fireEvent.mouseDown(screen.getByRole('tab', { name: '文章管理' }), { button: 0, ctrlKey: false });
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
      '/api/v1/publishing/posts/{id}/withdrawals',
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
  api.POST.mockResolvedValue(success({ revision: 3 }));
  render(<BlogSettings />);
  await screen.findByText('无法读取博客配置，请重试。');
  fireEvent.click(screen.getByRole('button', { name: '重试并确认站点发布结果' }));
  await waitFor(() => expect(api.POST).toHaveBeenCalledWith('/api/v1/publishing/publications', { body: pending }));
  await screen.findByRole('heading', { name: '站点公开版本已确认' });
});

async function prepareSite() {
  await screen.findByDisplayValue('我的博客');
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  fireEvent.click(screen.getByRole('button', { name: '保存草稿并预览' }));
  await screen.findByRole('button', { name: '确认发布站点资料' });
}
it('switches management tabs without discarding unsaved site fields or publishing them', async () => {
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  fireEvent.change(screen.getByLabelText('站点名称'), { target: { value: '未保存站点名称' } });
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  fireEvent.change(screen.getByLabelText('链接 1 名称'), { target: { value: '尚未保存的链接' } });
  fireEvent.mouseDown(screen.getByRole('tab', { name: '文章管理' }), { button: 0, ctrlKey: false });
  expect(screen.getByLabelText('搜索博客文章')).toBeVisible();
  fireEvent.mouseDown(screen.getByRole('tab', { name: '标签管理' }), { button: 0, ctrlKey: false });
  fireEvent.mouseDown(screen.getByRole('tab', { name: '站点资料' }), { button: 0, ctrlKey: false });
  expect(screen.getByLabelText('链接 1 名称')).toHaveValue('尚未保存的链接');
  fireEvent.click(screen.getByRole('button', { name: '上一步' }));
  expect(screen.getByLabelText('站点名称')).toHaveValue('未保存站点名称');
  expect(api.PUT).not.toHaveBeenCalled();
  expect(api.POST).not.toHaveBeenCalled();
});
it('requires a rendered site preview before explicit confirmation and can return to editable content', async () => {
  render(<BlogSettings />);
  await prepareSite();
  expect(screen.getByRole('button', { name: '确认发布站点资料' })).toBeDisabled();
  expect(api.POST.mock.calls.filter(call => call[0] === '/api/v1/publishing/publications')).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: '返回修改' }));
  expect(screen.getByLabelText('关于页正文')).toHaveValue('保留正文格式');
  fireEvent.change(screen.getByLabelText('链接 1 名称'), { target: { value: '预览后修改' } });
  fireEvent.click(screen.getByRole('button', { name: '保存草稿并预览' }));
  await screen.findByRole('button', { name: '确认发布站点资料' });
  expect(screen.getByRole('button', { name: '确认发布站点资料' })).toBeDisabled();
});
it('shows a separate authoritative site success result and focuses continue editing', async () => {
  render(<BlogSettings />);
  await prepareSite();
  fireEvent.click(screen.getByRole('button', { name: '模拟站点预览完成' }));
  const readCount = api.GET.mock.calls.length;
  api.GET.mockRejectedValue(new Error('模拟后续读取失败'));
  fireEvent.click(screen.getByRole('button', { name: '确认发布站点资料' }));
  await screen.findByRole('heading', { name: '站点公开版本已确认' });
  expect(screen.getByRole('link', { name: '查看博客页面' })).toHaveAttribute(
    'href',
    'http://localhost:3000/blog/alice',
  );
  expect(screen.queryByRole('button', { name: '确认发布站点资料' })).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: '继续编辑' })).toHaveFocus());
  expect(api.GET).toHaveBeenCalledTimes(readCount);
  fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
  expect(screen.getByLabelText('站点名称')).toHaveValue('我的博客');
});
it('keeps an unknown publication visible and disables tab changes until retry confirms the same operation', async () => {
  render(<BlogSettings />);
  await prepareSite();
  fireEvent.click(screen.getByRole('button', { name: '模拟站点预览完成' }));
  api.POST.mockRejectedValueOnce(new Error('模拟响应丢失'));
  fireEvent.click(screen.getByRole('button', { name: '确认发布站点资料' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('alert')).toHaveTextContent('模拟响应丢失');
  expect(screen.getByRole('tab', { name: '文章管理' })).toBeDisabled();
  expect(screen.getByRole('tab', { name: '标签管理' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: '返回修改' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '重试并确认站点发布结果' }));
  await screen.findByRole('heading', { name: '站点公开版本已确认' });
  const attempts = api.POST.mock.calls.filter(call => call[0] === '/api/v1/publishing/publications');
  expect(attempts).toHaveLength(2);
  expect(attempts[1]?.[1]).toEqual(attempts[0]?.[1]);
});
it('leaves about and links editable after preview preparation is rejected', async () => {
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  api.POST.mockResolvedValueOnce({
    error: { code: 'revision_conflict', desc: '模拟预览冲突', data: null },
    response: new Response(null, { status: 409 }),
  });
  fireEvent.click(screen.getByRole('button', { name: '保存草稿并预览' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('alert')).toHaveTextContent('模拟预览冲突');
  expect(screen.getByLabelText('关于页正文')).toBeVisible();
  expect(screen.getByRole('button', { name: '保存草稿并预览' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: '确认发布站点资料' })).not.toBeInTheDocument();
});
it('updates the withdrawn row from its receipt even if list refresh fails afterward', async () => {
  const get = api.GET.getMockImplementation()!;
  api.GET.mockImplementation(async (path: string, ...args: unknown[]) => {
    const result = await get(path, ...args);
    if (path.endsWith('/posts')) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return result;
  });
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  fireEvent.mouseDown(screen.getByRole('tab', { name: '文章管理' }), { button: 0, ctrlKey: false });
  await waitFor(() => expect(screen.getByRole('button', { name: '撤回' })).toBeEnabled());
  confirmation.mockResolvedValueOnce(true);
  api.GET.mockRejectedValue(new Error('刷新列表失败'));
  fireEvent.click(screen.getByRole('button', { name: '撤回' }));
  await screen.findByText('文章已撤回。');
  expect(screen.getByText('已撤回', { selector: 'span' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '撤回' })).not.toBeInTheDocument();
  expect(await screen.findByText('刷新列表失败')).toBeVisible();
  expect(screen.getByRole('tab', { name: '站点资料' })).toBeEnabled();
});
it('keeps a withdrawal retry available when a refreshed list already reports the post withdrawn', async () => {
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  fireEvent.mouseDown(screen.getByRole('tab', { name: '文章管理' }), { button: 0, ctrlKey: false });
  await waitFor(() => expect(screen.getByRole('button', { name: '撤回' })).toBeEnabled());
  confirmation.mockResolvedValueOnce(true);
  api.POST.mockRejectedValueOnce(new Error('撤回回执丢失'));
  fireEvent.click(screen.getByRole('button', { name: '撤回' }));
  await screen.findByRole('button', { name: '重试撤回' });
  const request = api.POST.mock.calls[0]?.[1];
  api.GET.mockResolvedValue(
    success({
      items: [{ ...post, revision: 4, status: 'withdrawn', currentVersionId: null }],
      total: 1,
      page: 1,
      pageSize: 20,
    }),
  );
  fireEvent.change(screen.getByLabelText('搜索博客文章'), { target: { value: '已发布文章' } });
  await screen.findByText('已撤回', { selector: 'span' });
  fireEvent.click(screen.getByRole('button', { name: '重试撤回' }));
  await screen.findByText('文章已撤回。');
  expect(api.POST.mock.calls[1]?.[1]).toEqual(request);
  expect(screen.getByRole('tab', { name: '站点资料' })).toBeEnabled();
});
it('retains a newer withdrawal receipt when the refreshed page returns its older published revision', async () => {
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  fireEvent.mouseDown(screen.getByRole('tab', { name: '文章管理' }), { button: 0, ctrlKey: false });
  await waitFor(() => expect(screen.getByRole('button', { name: '撤回' })).toBeEnabled());
  const previousReads = api.GET.mock.calls.length;
  confirmation.mockResolvedValueOnce(true);
  fireEvent.click(screen.getByRole('button', { name: '撤回' }));
  await screen.findByText('文章已撤回。');
  await waitFor(() => expect(api.GET.mock.calls.length).toBeGreaterThan(previousReads));
  const articles = within(screen.getByRole('tabpanel', { name: '文章管理' }));
  await waitFor(() => expect(articles.queryByText(/正在读取/)).not.toBeInTheDocument());
  expect(screen.getByText('已撤回', { selector: 'span' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '撤回' })).not.toBeInTheDocument();
});

it('refreshes the published filter and total after withdrawing its last matching post', async () => {
  let withdrawn = false;
  api.GET.mockImplementation(async (path: string, options?: { params: { query: { status?: string } } }) =>
    success(
      path.endsWith('/site')
        ? site
        : path.endsWith('/tags')
          ? { items: [], total: 0, page: 1, pageSize: 20 }
          : {
              items: withdrawn && options?.params.query.status === 'published' ? [] : [post],
              total: withdrawn && options?.params.query.status === 'published' ? 0 : 1,
              page: 1,
              pageSize: 20,
            },
    ),
  );
  api.POST.mockImplementation(async () => {
    withdrawn = true;
    return success({ ownerId: post.id, revision: 4, version: 1, status: 'withdrawn' });
  });
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  fireEvent.mouseDown(screen.getByRole('tab', { name: '文章管理' }), { button: 0, ctrlKey: false });
  fireEvent.click(screen.getByRole('combobox', { name: '文章状态' }));
  fireEvent.click(await screen.findByRole('option', { name: '已发布' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '撤回' })).toBeEnabled());
  expect(screen.getByText(/共 1 篇/)).toBeVisible();
  confirmation.mockResolvedValueOnce(true);
  fireEvent.click(screen.getByRole('button', { name: '撤回' }));
  await screen.findByText('文章已撤回。');
  await waitFor(() => expect(screen.queryByText('已发布文章')).not.toBeInTheDocument());
  expect(screen.getByText(/共 0 篇/)).toBeVisible();
});

it('filters article drafts by search and status while retaining source and public links', async () => {
  const pending = {
    ...post,
    id: 'draft-post',
    status: 'unpublished',
    currentVersionId: null,
    fixedSlug: null,
    metadata: { ...post.metadata, title: '新的发布草稿' },
  };
  api.GET.mockImplementation(async (path: string, options?: { params: { query: { q?: string; status?: string } } }) => {
    const items = [post, pending].filter(
      value =>
        (!options?.params.query.q || value.metadata.title.includes(options.params.query.q)) &&
        (!options?.params.query.status || value.status === options.params.query.status),
    );
    return success(
      path.endsWith('/site')
        ? site
        : path.endsWith('/tags')
          ? { items: [], total: 0, page: 1, pageSize: 20 }
          : { items, total: items.length, page: 1, pageSize: 20 },
    );
  });
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  fireEvent.mouseDown(screen.getByRole('tab', { name: '文章管理' }), { button: 0, ctrlKey: false });
  expect(await screen.findByRole('link', { name: '打开公开页面' })).toHaveAttribute(
    'href',
    `${location.origin}/blog/alice/published`,
  );
  fireEvent.change(screen.getByLabelText('搜索博客文章'), { target: { value: '新的' } });
  expect(await screen.findByText('新的发布草稿')).toBeVisible();
  await waitFor(() => expect(screen.queryByText('已发布文章')).not.toBeInTheDocument());
  fireEvent.change(screen.getByLabelText('搜索博客文章'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('combobox', { name: '文章状态' }));
  fireEvent.click(await screen.findByRole('option', { name: '已发布' }));
  expect(await screen.findByText('已发布文章')).toBeVisible();
  await waitFor(() => expect(screen.queryByText('新的发布草稿')).not.toBeInTheDocument());
});

it('explains an empty site name and focuses it before advancing', async () => {
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  fireEvent.change(screen.getByLabelText('站点名称'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('alert')).toHaveTextContent('请填写站点名称。');
  expect(screen.getByLabelText('站点名称')).toHaveFocus();
  expect(api.PUT).not.toHaveBeenCalled();
});

it('locks management tabs during tag refresh and restores them after the read finishes', async () => {
  const records = [
    {
      ...post,
      status: 'published' as const,
      publishedAt: '2026-10-07T00:00:00.000Z',
      metadata: { ...post.metadata, tags: [{ name: '写作', slug: 'writing' }] },
    },
  ];
  api.GET.mockImplementation(async (path: string) =>
    success(
      path.endsWith('/site')
        ? site
        : path.endsWith('/tags')
          ? { items: [{ name: '写作', slug: 'writing', names: ['写作'], count: 1 }], total: 1, page: 1, pageSize: 20 }
          : { items: records, total: records.length, page: 1, pageSize: 20 },
    ),
  );
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  fireEvent.mouseDown(screen.getByRole('tab', { name: '标签管理' }), { button: 0, ctrlKey: false });
  type TagResult = ReturnType<
    typeof success<{
      items: { name: string; slug: string; names: string[]; count: number }[];
      total: number;
      page: number;
      pageSize: number;
    }>
  >;
  let finish!: (value: TagResult) => void;
  const pending = new Promise<TagResult>(resolve => {
    finish = resolve;
  });
  const reload = screen.getByRole('button', { name: '重新读取标签' });
  await waitFor(() => expect(reload).toBeEnabled());
  api.GET.mockImplementationOnce(() => pending);
  fireEvent.click(reload);
  try {
    expect(screen.getByRole('tab', { name: '文章管理' })).toBeDisabled();
    expect(screen.getByRole('tab', { name: '站点资料' })).toBeDisabled();
    fireEvent.mouseDown(screen.getByRole('tab', { name: '文章管理' }), { button: 0, ctrlKey: false });
    fireEvent.mouseDown(screen.getByRole('tab', { name: '站点资料' }), { button: 0, ctrlKey: false });
    expect(screen.getByRole('tab', { name: '标签管理' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('button', { name: '撤回' })).not.toBeInTheDocument();
    expect(api.POST).not.toHaveBeenCalled();
  } finally {
    await act(async () => {
      finish(
        success({
          items: [{ name: '写作', slug: 'writing', names: ['写作'], count: 1 }],
          total: 1,
          page: 1,
          pageSize: 20,
        }),
      );
    });
  }
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('已重新读取标签，请核对当前文章后继续。'));
  expect(screen.getByRole('tab', { name: '文章管理' })).toBeEnabled();
  expect(screen.getByRole('tab', { name: '站点资料' })).toBeEnabled();
  fireEvent.mouseDown(screen.getByRole('tab', { name: '文章管理' }), { button: 0, ctrlKey: false });
  expect(await screen.findByRole('button', { name: '撤回' })).toBeVisible();
});

it('keeps second-page tag receipts after a slow page read so withdrawal uses the new revision', async () => {
  let records = Array.from({ length: 21 }, (_, i) => ({
    ...post,
    id: `entry-${String(i).padStart(2, '0')}`,
    metadata: { ...post.metadata, title: `文章 ${i}`, tags: [{ name: '旧标签', slug: 'shared' }] },
  }));
  api.GET.mockImplementation(
    async (path: string, options?: { params: { query: { page?: number; pageSize?: number; tag?: string } } }) => {
      if (path.endsWith('/site')) return success(site);
      if (path.endsWith('/tags'))
        return success({
          items: [
            {
              name: records[0]!.metadata.tags[0]!.name,
              slug: 'shared',
              names: [records[0]!.metadata.tags[0]!.name],
              count: 21,
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        });
      const query = options?.params.query;
      if ((query?.page ?? 1) > 1) await new Promise(resolve => setTimeout(resolve, 1_500));
      const items = query?.tag ? records : (query?.page ?? 1) > 1 ? records.slice(20) : records.slice(0, 20);
      return success({ items, total: 21, page: query?.page ?? 1, pageSize: query?.pageSize ?? 20 });
    },
  );
  api.POST.mockImplementation(
    async (path: string, { body }: { body: { baseRevision: number; replacement: { name: string; slug: string } } }) => {
      if (path.endsWith('/tags/changes')) {
        records = records.map(value => ({
          ...value,
          revision: value.revision + 1,
          metadata: { ...value.metadata, tags: [body.replacement] },
        }));
        return success(records);
      }
      return success({ ownerId: 'entry-20', revision: 5, version: 1, status: 'withdrawn' });
    },
  );
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  fireEvent.mouseDown(screen.getByRole('tab', { name: '文章管理' }), { button: 0, ctrlKey: false });
  const nextPage = within(screen.getByRole('navigation', { name: '文章管理分页' })).getByRole('button', {
    name: '下一页',
  });
  await waitFor(() => expect(nextPage).toBeEnabled(), { timeout: 5_000 });
  fireEvent.click(nextPage);
  await screen.findByText('文章 20', {}, { timeout: 5_000 });
  fireEvent.mouseDown(screen.getByRole('tab', { name: '标签管理' }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole('button', { name: '重命名 旧标签' }));
  await screen.findByText(/本批 21 篇文章/);
  fireEvent.change(screen.getByLabelText('标签名称'), { target: { value: '新标签' } });
  fireEvent.click(screen.getByRole('button', { name: '确认修改草稿' }));
  await screen.findByText(/已更新 21 篇文章/);
  fireEvent.mouseDown(screen.getByRole('tab', { name: '文章管理' }), { button: 0, ctrlKey: false });
  await waitFor(() => expect(screen.getByRole('button', { name: '撤回' })).toBeEnabled(), { timeout: 5_000 });
  confirmation.mockResolvedValueOnce(true);
  fireEvent.click(screen.getByRole('button', { name: '撤回' }));
  await waitFor(() =>
    expect(api.POST).toHaveBeenCalledWith(
      '/api/v1/publishing/posts/{id}/withdrawals',
      expect.objectContaining({
        params: { path: { id: 'entry-20' } },
        body: expect.objectContaining({ baseRevision: 4 }),
      }),
    ),
  );
});

// Losing the dirty blocker would allow category navigation to discard local edits.
it('blocks a settings category change until local site edits are discarded or leaving is confirmed', async () => {
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  expect(blocker.mock.lastCall?.[0].disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('站点名称'), { target: { value: '本地未保存' } });
  expect(screen.getByText('有未保存的修改')).toBeVisible();
  expect(blocker.mock.lastCall?.[0].enableBeforeUnload).toBe(true);
  let decision!: Promise<boolean>;
  act(() => {
    decision = blocker.mock.lastCall?.[0].shouldBlockFn();
  });
  fireEvent.click(await screen.findByRole('button', { name: '继续编辑' }));
  await expect(decision).resolves.toBe(true);
  expect(screen.getByLabelText('站点名称')).toHaveValue('本地未保存');
  act(() => {
    decision = blocker.mock.lastCall?.[0].shouldBlockFn();
  });
  fireEvent.click(await screen.findByRole('button', { name: '放弃并离开' }));
  await expect(decision).resolves.toBe(false);
  confirmation.mockResolvedValueOnce(true);
  fireEvent.click(screen.getByRole('button', { name: '重新读取' }));
  await waitFor(() => expect(screen.getByLabelText('站点名称')).toHaveValue('我的博客'));
  expect(blocker.mock.lastCall?.[0].disabled).toBe(true);
  expect(api.PUT).not.toHaveBeenCalled();
  expect(api.POST).not.toHaveBeenCalled();
});

it('ignores composing Enter and Escape in the article status select', async () => {
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  fireEvent.mouseDown(screen.getByRole('tab', { name: '文章管理' }), { button: 0, ctrlKey: false });
  const trigger = screen.getByRole('combobox', { name: '文章状态' });
  fireEvent.compositionStart(trigger);
  fireEvent.keyDown(trigger, { key: 'Enter', keyCode: 229, isComposing: true });
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  fireEvent.compositionEnd(trigger);
  fireEvent.click(trigger);
  const list = await screen.findByRole('listbox');
  fireEvent.compositionStart(list);
  fireEvent.keyDown(list, { key: 'Escape', keyCode: 229, isComposing: true });
  expect(list).toBeVisible();
  fireEvent.compositionEnd(list);
});
it('offers to keep editing, save the server draft, or discard when leaving dirty site settings', async () => {
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  fireEvent.change(screen.getByLabelText('站点名称'), { target: { value: '已修改' } });
  let decision!: Promise<boolean>;
  act(() => {
    decision = blocker.mock.lastCall?.[0].shouldBlockFn();
  });
  expect(await screen.findByRole('dialog', { name: '站点资料尚未保存' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
  await expect(decision).resolves.toBe(true);
  expect(screen.getByLabelText('站点名称')).toHaveValue('已修改');
  act(() => {
    decision = blocker.mock.lastCall?.[0].shouldBlockFn();
  });
  fireEvent.click(await screen.findByRole('button', { name: '保存草稿并离开' }));
  await expect(decision).resolves.toBe(false);
  expect(api.PUT).toHaveBeenCalledOnce();
  expect(api.POST).not.toHaveBeenCalled();
});
it('restores the saved management step after leaving and isolates another owner', async () => {
  const first = render(<BlogSettings viewKey="owner-a" />);
  await screen.findByDisplayValue('我的博客');
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  expect(screen.getByRole('heading', { name: '关于页' })).toBeVisible();
  first.unmount();
  const second = render(<BlogSettings viewKey="owner-a" />);
  await screen.findByDisplayValue('我的博客');
  expect(screen.getByRole('heading', { name: '关于页' })).toBeVisible();
  second.unmount();
  render(<BlogSettings viewKey="owner-b" />);
  await screen.findByDisplayValue('我的博客');
  expect(screen.getByRole('button', { name: '下一步' })).toBeVisible();
});
it('keeps the user on the same dirty form when saving before departure fails', async () => {
  api.PUT.mockRejectedValueOnce(Error('offline'));
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  fireEvent.change(screen.getByLabelText('站点名称'), { target: { value: '尚未保存' } });
  let decision!: Promise<boolean>;
  act(() => {
    decision = blocker.mock.lastCall?.[0].shouldBlockFn();
  });
  fireEvent.click(await screen.findByRole('button', { name: '保存草稿并离开' }));
  await expect(decision).resolves.toBe(true);
  expect(screen.getByLabelText('站点名称')).toHaveValue('尚未保存');
  await waitFor(() => expect(screen.getByText('保存草稿失败，请重试。')).toBeVisible());
});

it('opens published management without a separate build-status request', async () => {
  render(<BlogSettings />);
  await screen.findByLabelText('站点名称');
  await waitFor(() => expect(api.GET.mock.calls.length).toBeGreaterThan(0));
  expect(api.GET.mock.calls.some(call => String(call[0]).includes('/site/build'))).toBe(false);
  expect(screen.queryByRole('button', { name: '重试页面构建' })).not.toBeInTheDocument();
});

it('displays studio hero stats and live site profile preview without extra API calls', async () => {
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  const hero = screen.getByRole('banner', { name: '站点状态' });
  expect(within(hero).getByRole('link', { name: '访问博客' })).toHaveAttribute('href', `${location.origin}/blog/alice`);
  const stats = within(hero).getByLabelText('站点数据概览');
  expect(stats).toHaveTextContent('已发布');
  expect(stats).toHaveTextContent('1');

  const preview = screen.getByRole('complementary', { name: '首页资料示意' });
  expect(within(preview).getByText('我的博客')).toBeVisible();
  expect(within(preview).getByText('记录与思考')).toBeVisible();

  const readsBeforeEdit = api.GET.mock.calls.length;
  fireEvent.change(screen.getByLabelText('站点名称'), { target: { value: '我的花园笔记' } });
  fireEvent.change(screen.getByLabelText('一句话介绍'), { target: { value: '每周更新思考与工程实践' } });
  expect(within(preview).getByText('我的花园笔记')).toBeVisible();
  expect(within(preview).getByText('每周更新思考与工程实践')).toBeVisible();
  expect(api.GET).toHaveBeenCalledTimes(readsBeforeEdit);
});

it('shows server totals regardless of the current article page and keeps site editing available when article reads fail', async () => {
  api.GET.mockImplementation(async (path: string, options?: { params: { query: { status?: string } } }) => {
    if (path.endsWith('/site')) return success(site);
    if (path.endsWith('/tags')) return success({ items: [], total: 7, page: 1, pageSize: 1 });
    const status = options?.params.query.status;
    if (!status) throw new Error('无法读取文章列表');
    return success({ items: [], total: status === 'published' ? 21 : 34, page: 1, pageSize: 1 });
  });
  render(<BlogSettings initialTab="posts" />);
  expect(await screen.findByText('无法读取文章列表')).toBeVisible();
  fireEvent.mouseDown(screen.getByRole('tab', { name: '站点资料' }), { button: 0, ctrlKey: false });
  expect(await screen.findByDisplayValue('我的博客')).toBeVisible();
  const stats = screen.getByLabelText('站点数据概览');
  await waitFor(() => expect(stats).toHaveTextContent('已发布21'));
  expect(stats).toHaveTextContent('草稿34');
  expect(stats).toHaveTextContent('标签7');
  fireEvent.change(screen.getByLabelText('站点名称'), { target: { value: '仍能编辑' } });
  expect(screen.getByRole('button', { name: '保存草稿' })).toBeEnabled();
});

it('keeps previously loaded search results visible with inline loading during a slow read and retries failed filters in place', async () => {
  render(<BlogSettings initialTab="posts" />);
  await screen.findByRole('heading', { name: '已发布文章' });
  await screen.findByDisplayValue('我的博客');
  let fail!: (reason: Error) => void;
  api.GET.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
  );
  fireEvent.change(screen.getByLabelText('搜索博客文章'), { target: { value: '新文章' } });
  expect(screen.getByRole('heading', { name: '已发布文章' })).toBeVisible();
  expect(screen.getByRole('status', { name: '正在读取博客文章' })).toBeInTheDocument();
  expect(screen.queryByText('正在读取博客文章…')).not.toBeInTheDocument();
  await act(async () => fail(new Error('暂时离线')));
  expect(screen.getByRole('alert')).toHaveTextContent('暂时离线');
  api.GET.mockResolvedValueOnce(success({ items: [], total: 0, page: 1, pageSize: 20 }));
  fireEvent.click(screen.getByRole('button', { name: '重试读取文章' }));
  expect(await screen.findByText('没有符合筛选条件的文章。')).toBeVisible();
});

it('keeps site fields in place without inserting a loading skeleton above the form during reload', async () => {
  render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  let finishReload!: () => void;
  api.GET.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finishReload = () => resolve(success(site));
      }),
  );
  fireEvent.click(screen.getByRole('button', { name: '重新读取' }));
  expect(screen.getByLabelText('站点名称')).toBeVisible();
  expect(screen.queryByText('正在读取博客设置…')).not.toBeInTheDocument();
  await act(async () => finishReload());
  expect(screen.getByLabelText('站点名称')).toHaveValue('我的博客');
});

it('renders a single-row site action bar and hides the footer bar on empty management tabs', async () => {
  const { container } = render(<BlogSettings />);
  await screen.findByDisplayValue('我的博客');
  const actions = container.querySelector('[data-blog-settings-actions]');
  expect(actions).toBeInTheDocument();
  expect(actions).toHaveTextContent('资料已保存为草稿，博客尚未更新');
  expect(actions?.querySelectorAll('p')).toHaveLength(1);

  fireEvent.change(screen.getByLabelText('站点名称'), { target: { value: '我的新博客' } });
  expect(actions).toHaveTextContent('有未保存的修改');
  expect(actions).not.toHaveTextContent('资料已保存为草稿，博客尚未更新');
  expect(actions?.querySelectorAll('p')).toHaveLength(1);

  fireEvent.mouseDown(screen.getByRole('tab', { name: '文章管理' }), { button: 0, ctrlKey: false });
  await screen.findByRole('heading', { name: '已发布文章' });
  expect(container.querySelector('[data-blog-settings-actions]')).not.toBeInTheDocument();
});
