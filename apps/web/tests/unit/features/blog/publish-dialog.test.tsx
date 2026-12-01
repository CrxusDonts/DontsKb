import type { EditorDocument } from '@dontskb/editor';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { BlogApiError } from '../../../../src/features/blog/blog-api';
import { PublicationCover } from '../../../../src/features/blog/publication-summary';
import { PublishAction } from '../../../../src/features/blog/publish-dialog';

const mocks = vi.hoisted(() => ({
  generate: vi.fn(),
  GET: vi.fn(),
  image: vi.fn(() => ({ url: undefined, error: undefined as string | undefined, retry: vi.fn(), onError: vi.fn() })),
}));
vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => mocks }));
vi.mock('../../../../src/features/assets/asset-content', () => ({
  useProtectedImage: mocks.image,
}));
vi.mock('../../../../src/features/blog/preview-frame', () => ({
  PreviewFrame: ({ onReady }: { onReady: (ready: boolean) => void }) => (
    <button onClick={() => onReady(true)}>模拟博客预览加载完成</button>
  ),
}));
vi.mock('@tanstack/react-router', () => ({ useBlocker: () => undefined }));
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const content: EditorDocument = {
  type: 'doc',
  content: [
    { type: 'paragraph', attrs: { blockId: 'p' }, content: [{ type: 'text', text: '这是正在编辑的最新正文。' }] },
  ],
};
function fixture(post: unknown = null, sourceError?: Error, knownPosts: unknown[] = [], sourceWait?: Promise<void>) {
  const api = {
    suggestMetadata: mocks.generate,
    posts: vi.fn(async () => ({ items: knownPosts, total: knownPosts.length, nextCursor: null })),
    tags: vi.fn(async (_query?: { q?: string; cursor?: string }, _signal?: AbortSignal) => ({
      items: knownPosts.flatMap(
        value => (value as { metadata: { tags: { name: string; slug: string }[] } }).metadata.tags,
      ),
      total: knownPosts.length,
      nextCursor: null as string | null,
    })),
    source: vi.fn(async () => {
      if (sourceWait) await sourceWait;
      if (sourceError) throw sourceError;
      return { origin: 'https://blog.example.test', siteKey: 'alice', post, sourceRevision: 2 };
    }),
    savePost: vi.fn(async (_documentId: string, _baseRevision: number, _metadata: unknown) => ({
      id: 'post',
      revision: 1,
    })),
    prepare: vi.fn(async () => ({ id: 'preview', warnings: [], previousHtml: null as string | null })),
    publish: vi.fn(async (_request: { previewId: string; operationId: string }) => ({
      ownerId: 'post',
      revision: 2,
      version: 1,
      status: 'published',
      url: 'https://blog.example.test/blog/confirmed',
      publishedAt: '2026-10-07T00:00:00.000Z',
    })),
  };
  const beforePublish = vi.fn(async () => 3);
  const action = (article: EditorDocument) => (
    <PublishAction
      documentId={id}
      title="中文文章"
      content={article}
      beforePublish={beforePublish}
      apiOverride={api as never}
    />
  );
  const view = render(action(content));
  fireEvent.click(screen.getByRole('button', { name: '发布到博客' }));
  return { api, beforePublish, changeContent: (article: EditorDocument) => view.rerender(action(article)) };
}
beforeEach(() => {
  sessionStorage.clear();
  mocks.generate.mockReset().mockRejectedValue(new Error('AI 暂时不可用'));
  mocks.GET.mockReset().mockResolvedValue({ data: { defaultModelId: null, connections: [] } });
});
const suggestion = { title: '思考与写作', summary: '写作实践摘要', slug: 'thinking', tags: ['写作'] };
it('automatically suggests public metadata only from the current plain text and keeps edits made while waiting', async () => {
  let resolve!: (value: typeof suggestion) => void;
  mocks.generate.mockImplementation(
    () =>
      new Promise(done => {
        resolve = done;
      }),
  );
  const { api } = fixture(null, undefined, [{ metadata: { tags: [{ name: '写作', slug: 'writing' }] } }]);
  await screen.findByLabelText('公开标题');
  expect(mocks.generate).toHaveBeenCalledWith(
    { title: '中文文章', text: '这是正在编辑的最新正文。' },
    expect.any(AbortSignal),
  );
  fireEvent.change(screen.getByLabelText('公开标题'), { target: { value: '作者修改' } });
  await act(async () => resolve(suggestion));
  expect(screen.getByLabelText('公开标题')).toHaveValue('作者修改');
  expect(screen.getByLabelText('摘要')).toHaveValue(suggestion.summary);
  expect(api.posts).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  const address = screen.getByLabelText<HTMLInputElement>('文章网址');
  expect(address.parentElement).toHaveTextContent(`https://blog.example.test/blog/alice/${address.value}`);
  fireEvent.click(screen.getByRole('button', { name: '保存文章并预览' }));
  await waitFor(() => expect(api.savePost).toHaveBeenCalled());
  expect(api.savePost.mock.calls[0]?.[2]).toMatchObject({
    title: '作者修改',
    summary: suggestion.summary,
    slug: expect.stringMatching(/^thinking-/),
    tags: [{ name: '写作', slug: 'writing' }],
  });
});
it('reuses a managed tag address across aliases and later search pages', async () => {
  let resolve!: (value: typeof suggestion) => void;
  mocks.generate.mockImplementation(
    () =>
      new Promise(done => {
        resolve = done;
      }),
  );
  const { api } = fixture();
  await screen.findByLabelText('公开标题');
  api.tags.mockImplementation(async query => {
    if (query?.q !== '写作') return { items: [], total: 0, nextCursor: null };
    if (query.cursor === '2')
      return {
        items: [{ name: '文字', names: ['文字', '写作'], count: 2, slug: 'published-tag' }],
        total: 51,
        nextCursor: null,
      };
    return { items: [], total: 51, nextCursor: '2' };
  });
  await act(async () => resolve(suggestion));
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  fireEvent.click(screen.getByRole('button', { name: '保存文章并预览' }));
  await waitFor(() => expect(api.savePost).toHaveBeenCalled());
  expect((api.savePost.mock.calls[0]?.[2] as { tags: unknown[] }).tags).toEqual([
    { name: '文字', slug: 'published-tag' },
  ]);
});
it('uses the latest document snapshot if it changes before publication information has loaded', async () => {
  let loaded!: () => void;
  const sourceWait = new Promise<void>(resolve => {
    loaded = resolve;
  });
  mocks.generate.mockResolvedValue(suggestion);
  const { changeContent } = fixture(null, undefined, [], sourceWait);
  changeContent({
    type: 'doc',
    content: [
      { type: 'paragraph', attrs: { blockId: 'updated' }, content: [{ type: 'text', text: '读取期间同步的正文' }] },
    ],
  });
  await act(async () => loaded());
  expect(mocks.generate).toHaveBeenCalledWith(
    { title: '中文文章', text: '读取期间同步的正文' },
    expect.any(AbortSignal),
  );
  expect(screen.getByLabelText('公开标题')).toHaveValue(suggestion.title);
});
it('only regenerates an existing publication on demand and keeps its fixed address', async () => {
  mocks.generate.mockResolvedValue(suggestion);
  const { api } = fixture({
    revision: 3,
    slug: 'old-path',
    status: 'published',
    metadata: {
      title: '既有标题',
      summary: '既有摘要',
      slug: 'old-path',
      tags: [],
      pinned: false,
      coverAssetId: null,
      downloadAssetIds: [],
    },
  });
  await screen.findByDisplayValue('既有标题');
  expect(mocks.generate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'AI 整理发布信息' }));
  await screen.findByDisplayValue(suggestion.title);
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  fireEvent.click(screen.getByRole('button', { name: '保存文章并预览' }));
  await waitFor(() => expect(api.savePost).toHaveBeenCalled());
  expect(api.savePost.mock.calls[0]?.[2]).toMatchObject({ slug: 'old-path' });
});
it.each(['scope', 'content', 'close'] as const)('discards delayed suggestions after %s changes', async change => {
  let resolve!: (value: typeof suggestion) => void;
  mocks.generate.mockImplementationOnce(
    () =>
      new Promise(done => {
        resolve = done;
      }),
  );
  const { changeContent } = fixture();
  await screen.findByLabelText('公开标题');
  const signal = mocks.generate.mock.calls[0]?.[1];
  expect(signal).toBeInstanceOf(AbortSignal);
  if (change === 'scope') fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  if (change === 'content') changeContent({ type: 'doc', content: [] });
  if (change === 'close') fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  expect(signal.aborted).toBe(true);
  await act(async () => resolve(suggestion));
  if (change === 'scope') fireEvent.click(screen.getByRole('button', { name: '上一步' }));
  if (change === 'close') fireEvent.click(screen.getByRole('button', { name: '发布到博客' }));
  await screen.findByDisplayValue('中文文章');
  expect(screen.getByLabelText('摘要')).toHaveValue('这是正在编辑的最新正文。');
});
it('prefills metadata and permits preview without typing an address, summary or tags', async () => {
  const { api, beforePublish } = fixture();
  await screen.findByDisplayValue('这是正在编辑的最新正文。');
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  fireEvent.click(screen.getByRole('button', { name: '保存文章并预览' }));
  await waitFor(() => expect(api.savePost).toHaveBeenCalled());
  expect(api.savePost.mock.calls[0]?.[2]).toMatchObject({
    title: '中文文章',
    summary: '这是正在编辑的最新正文。',
    slug: expect.stringMatching(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    tags: [],
    downloadAssetIds: [],
  });
  expect((api.savePost.mock.calls[0]?.[2] as { slug: string }).slug).not.toContain(id.replaceAll('-', ''));
  expect(beforePublish).toHaveBeenCalledOnce();
  expect(api.publish).not.toHaveBeenCalled();
});
it('explains an empty title on click instead of silently disabling the preview button', async () => {
  const { api } = fixture();
  await screen.findByDisplayValue('这是正在编辑的最新正文。');
  fireEvent.change(screen.getByLabelText('公开标题'), { target: { value: '' } });
  const button = screen.getByRole('button', { name: '下一步' });
  expect(button).toBeEnabled();
  fireEvent.click(button);
  await screen.findByText('请填写公开标题。');
  expect(screen.getByLabelText('公开标题')).toHaveFocus();
  expect(api.savePost).not.toHaveBeenCalled();
});

async function toPreview() {
  await screen.findByLabelText('公开标题');
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  fireEvent.click(screen.getByRole('button', { name: '保存文章并预览' }));
  await screen.findByRole('button', { name: '确认发布这个版本' });
}
async function readyPreview() {
  await toPreview();
  expect(screen.getByRole('button', { name: '确认发布这个版本' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '模拟博客预览加载完成' }));
}
it('step navigation preserves edits and never saves or publishes before preview', async () => {
  const { api, beforePublish } = fixture();
  await screen.findByLabelText('公开标题');
  expect(screen.queryByRole('region', { name: '文章封面' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('公开标题'), { target: { value: '我检查过的标题' } });
  fireEvent.change(screen.getByLabelText('摘要'), { target: { value: '我检查过的摘要' } });
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  expect(screen.getByRole('region', { name: '文章封面' })).toBeInTheDocument();
  expect(screen.getByLabelText('公开标题')).not.toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '上一步' }));
  expect(screen.getByLabelText('公开标题')).toHaveValue('我检查过的标题');
  expect(screen.getByLabelText('摘要')).toHaveValue('我检查过的摘要');
  expect(beforePublish).not.toHaveBeenCalled();
  expect(api.savePost).not.toHaveBeenCalled();
  expect(api.prepare).not.toHaveBeenCalled();
  expect(api.publish).not.toHaveBeenCalled();
});
it('returning from preview preserves metadata and requires a new preview before publishing', async () => {
  const { api } = fixture();
  await toPreview();
  fireEvent.click(screen.getByRole('button', { name: '返回修改' }));
  fireEvent.click(screen.getByRole('button', { name: '上一步' }));
  expect(screen.getByLabelText('公开标题')).toHaveValue('中文文章');
  fireEvent.change(screen.getByLabelText('公开标题'), { target: { value: '修改后的标题' } });
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  fireEvent.click(screen.getByRole('button', { name: '保存文章并预览' }));
  await waitFor(() => expect(api.prepare).toHaveBeenCalledTimes(2));
  expect(screen.getByRole('button', { name: '确认发布这个版本' })).toBeDisabled();
  expect(api.savePost.mock.calls[1]?.[2]).toMatchObject({ title: '修改后的标题' });
  expect(api.publish).not.toHaveBeenCalled();
});
it('shows a separate success receipt with the authoritative article URL and a focused done action', async () => {
  const { api } = fixture();
  await readyPreview();
  fireEvent.click(screen.getByRole('button', { name: '确认发布这个版本' }));
  await screen.findByRole('heading', { name: '文章公开版本已确认' });
  expect(await screen.findByRole('link', { name: /查看博客页面/ })).toHaveAttribute(
    'href',
    'https://blog.example.test/blog/confirmed',
  );
  expect(screen.queryByLabelText('公开标题')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '确认发布这个版本' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '完成' })).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: '完成' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(api.publish).toHaveBeenCalledOnce();
});
it('does not mask an accepted publication if reading source information afterward fails', async () => {
  const { api } = fixture();
  await readyPreview();
  api.source.mockRejectedValueOnce(new Error('刷新失败'));
  fireEvent.click(screen.getByRole('button', { name: '确认发布这个版本' }));
  await screen.findByRole('heading', { name: '文章公开版本已确认' });
  expect(await screen.findByRole('link', { name: /查看博客页面/ })).toHaveAttribute(
    'href',
    'https://blog.example.test/blog/confirmed',
  );
  expect(screen.queryByText('刷新失败')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '完成' })).toBeEnabled();
});
it('copies the authoritative receipt URL without publishing again', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const { api } = fixture();
  await readyPreview();
  fireEvent.click(screen.getByRole('button', { name: '确认发布这个版本' }));
  await screen.findByRole('heading', { name: '文章公开版本已确认' });
  expect(screen.getByLabelText('博客文章网址')).toHaveValue('https://blog.example.test/blog/confirmed');
  fireEvent.click(screen.getByRole('button', { name: '复制链接' }));
  await screen.findByText('链接已复制');
  expect(writeText).toHaveBeenCalledWith('https://blog.example.test/blog/confirmed');
  expect(api.publish).toHaveBeenCalledOnce();
});
it('keeps publication successful and the URL selectable when clipboard permission is denied', async () => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockRejectedValue(new Error('Permission denied')) },
  });
  fixture();
  await readyPreview();
  fireEvent.click(screen.getByRole('button', { name: '确认发布这个版本' }));
  await screen.findByRole('heading', { name: '文章公开版本已确认' });
  fireEvent.click(screen.getByRole('button', { name: '复制链接' }));
  await screen.findByText('无法复制，请选中网址手动复制。');
  expect(screen.getByLabelText('博客文章网址')).toHaveAttribute('readonly');
  expect(screen.getByRole('button', { name: '完成' })).toBeEnabled();
  expect(screen.getByRole('heading', { name: '文章公开版本已确认' })).toBeInTheDocument();
});
it('keeps an unknown result guarded and retries the same publication operation', async () => {
  const { api } = fixture();
  api.publish.mockRejectedValueOnce(new Error('模拟响应丢失'));
  await readyPreview();
  fireEvent.click(screen.getByRole('button', { name: '确认发布这个版本' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('alert')).toHaveTextContent('模拟响应丢失');
  expect(screen.getByRole('button', { name: '关闭' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '重试并确认发布结果' }));
  await screen.findByRole('heading', { name: '文章公开版本已确认' });
  expect(api.publish.mock.calls).toHaveLength(2);
  expect(api.publish.mock.calls[1]?.[0]).toEqual(api.publish.mock.calls[0]?.[0]);
  expect(api.prepare).toHaveBeenCalledOnce();
});
it('a known rejection explains the error and allows metadata correction instead of replaying the operation', async () => {
  const { api } = fixture();
  api.publish.mockRejectedValueOnce(new BlogApiError(409, '正文已变化，请重新预览'));
  await readyPreview();
  fireEvent.click(screen.getByRole('button', { name: '确认发布这个版本' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('alert')).toHaveTextContent('正文已变化，请重新预览');
  expect(screen.queryByRole('button', { name: '重试并确认发布结果' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '关闭' })).toBeEnabled();
  expect(screen.getByRole('button', { name: '保存文章并预览' })).toBeEnabled();
});
it('displays publication warnings and the previous public version before confirmation', async () => {
  const { api } = fixture();
  api.prepare.mockResolvedValueOnce({
    id: 'preview',
    warnings: [{ blockId: 'p', message: '这份附件不会公开', code: 'private-asset' }] as never,
    previousHtml: '<p>上一版正文</p>',
  });
  await toPreview();
  expect(screen.getByText('这份附件不会公开')).toBeInTheDocument();
  expect(screen.getByText('查看当前公开版本')).toBeInTheDocument();
  expect(screen.getByText('上一版正文')).toBeInTheDocument();
  expect(api.publish).not.toHaveBeenCalled();
});

it('cannot advance or save after source loading is rejected', async () => {
  const { api, beforePublish } = fixture(null, new BlogApiError(401, '请重新登录'));
  await screen.findByRole('alert');
  expect(screen.getByRole('alert')).toHaveTextContent('请重新登录');
  expect(screen.getByRole('button', { name: '下一步' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '重新读取发布信息' })).toBeEnabled();
  expect(beforePublish).not.toHaveBeenCalled();
  expect(api.savePost).not.toHaveBeenCalled();
  expect(api.prepare).not.toHaveBeenCalled();
});
it('keeps scope editable when preparing the preview fails', async () => {
  const { api } = fixture();
  api.prepare.mockRejectedValueOnce(new BlogApiError(409, '保存版本已过期'));
  await screen.findByLabelText('公开标题');
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  fireEvent.click(screen.getByRole('button', { name: '保存文章并预览' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('alert')).toHaveTextContent('保存版本已过期');
  expect(screen.getByRole('region', { name: '文章封面' })).toBeVisible();
  expect(screen.getByRole('button', { name: '保存文章并预览' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: '确认发布这个版本' })).not.toBeInTheDocument();
  expect(api.publish).not.toHaveBeenCalled();
});

it('reuses the managed tag address after a display-name rename instead of inventing a duplicate', async () => {
  const { api } = fixture(null, undefined, [
    { id: 'known', metadata: { tags: [{ name: '智能工具', slug: 'ai-tools' }] } },
  ]);
  await screen.findByDisplayValue('这是正在编辑的最新正文。');
  await screen.findByRole('button', { name: '使用已有标签 智能工具' });
  fireEvent.change(screen.getByLabelText('标签'), { target: { value: '智能工具' } });
  await waitFor(() => expect(screen.getByRole('button', { name: '添加标签' })).toBeEnabled());
  fireEvent.keyDown(screen.getByLabelText('标签'), { key: 'Enter' });
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  fireEvent.click(screen.getByRole('button', { name: '保存文章并预览' }));
  await waitFor(() => expect(api.savePost).toHaveBeenCalled());
  expect(api.savePost.mock.calls[0]?.[2]).toMatchObject({ tags: [{ name: '智能工具', slug: 'ai-tools' }] });
});

it('keeps a pasted tag name when Enter arrives before its authoritative lookup and while the response is pending', async () => {
  const { api } = fixture();
  await screen.findByDisplayValue('这是正在编辑的最新正文。');
  let resolve!: (value: { items: { name: string; slug: string }[]; total: number; nextCursor: null }) => void;
  const pending = new Promise<{ items: { name: string; slug: string }[]; total: number; nextCursor: null }>(done => {
    resolve = done;
  });
  api.tags.mockImplementation(() => pending);
  const input = screen.getByLabelText('标签');
  fireEvent.change(input, { target: { value: '智能工具' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(screen.queryByRole('button', { name: '移除标签 智能工具' })).not.toBeInTheDocument();
  expect(input).toHaveValue('智能工具');
  await waitFor(() => expect(api.tags).toHaveBeenCalledWith({ q: '智能工具' }));
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(screen.queryByRole('button', { name: '移除标签 智能工具' })).not.toBeInTheDocument();
  resolve({ items: [{ name: '智能工具', slug: 'ai-tools' }], total: 1, nextCursor: null });
  await screen.findByRole('button', { name: '使用已有标签 智能工具' });
  fireEvent.keyDown(input, { key: 'Enter' });
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  fireEvent.click(screen.getByRole('button', { name: '保存文章并预览' }));
  await waitFor(() => expect(api.savePost).toHaveBeenCalled());
  expect(api.savePost.mock.calls[0]?.[2]).toMatchObject({ tags: [{ name: '智能工具', slug: 'ai-tools' }] });
});

it('uses a modal dialog, preserves composition Escape and changes pinning only on explicit switch activation', async () => {
  const { api } = fixture();
  await screen.findByLabelText('公开标题');
  expect(screen.getByRole('dialog', { name: '发布到博客' })).toHaveAttribute('aria-modal', 'true');
  fireEvent.keyDown(screen.getByLabelText('公开标题'), { key: 'Escape', isComposing: true });
  expect(screen.getByRole('dialog', { name: '发布到博客' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  fireEvent.click(screen.getByText('更多选项'));
  const pinned = screen.getByRole('switch', { name: '首页置顶' });
  expect(pinned).toHaveAttribute('aria-checked', 'false');
  fireEvent.click(pinned);
  expect(pinned).toHaveAttribute('aria-checked', 'true');
  expect(api.savePost).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '保存文章并预览' }));
  await waitFor(() => expect(api.savePost).toHaveBeenCalled());
  expect(api.savePost.mock.calls[0]?.[2]).toMatchObject({ pinned: true });
});

it('replaces cover loading with a retry when protected image loading fails', () => {
  const view = render(<PublicationCover assetId="cover" />);
  expect(screen.getByLabelText('封面正在加载')).toBeVisible();
  const retry = vi.fn();
  mocks.image.mockReturnValueOnce({ url: undefined, error: '无法加载图片，请重试。', onError: vi.fn(), retry });
  view.rerender(<PublicationCover assetId="cover" />);
  expect(screen.queryByLabelText('封面正在加载')).not.toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('封面加载失败');
  fireEvent.click(screen.getByRole('button', { name: '重试加载封面' }));
  expect(retry).toHaveBeenCalledOnce();
});
