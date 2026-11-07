vi.mock('../../../../src/app/capabilities', () => ({
  backendCapabilities: { agent: true },
  legacyAgentEnabled: true,
  personalAgentEnabled: () => false,
}));

import type { EditorDocument } from '@dontskb/editor';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { BlogApiError } from '../../../../src/features/blog/blog-api';
import { PublishAction } from '../../../../src/features/blog/publish-dialog';

const mocks = vi.hoisted(() => ({ generate: vi.fn(), cancel: vi.fn(), GET: vi.fn() }));
vi.mock('../../../../src/app/providers', () => ({ useApiClient: () => mocks, useBackendClient: () => mocks }));
vi.mock('../../../../src/features/blog/blog-metadata-assistant', () => ({
  BlogMetadataAssistant: class {
    generate = mocks.generate;
    cancel = mocks.cancel;
  },
}));
vi.mock('../../../../src/features/assets/asset-content', () => ({
  useProtectedImage: () => ({ url: undefined, onError: vi.fn() }),
}));
vi.mock('../../../../src/features/blog/preview-frame', () => ({
  PreviewFrame: ({ onReady }: { onReady: (ready: boolean) => void }) => (
    <button onClick={() => onReady(true)}>模拟博客预览加载完成</button>
  ),
}));
vi.mock('@tanstack/react-router', () => ({ useBlocker: () => undefined }));
vi.mock('../../../../src/ui/dialog', () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div role="dialog">{children}</div> : null,
}));
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const content: EditorDocument = {
  type: 'doc',
  content: [
    { type: 'paragraph', attrs: { blockId: 'p' }, content: [{ type: 'text', text: '这是正在编辑的最新正文。' }] },
  ],
};
function fixture(post: unknown = null, sourceError?: Error, knownPosts: unknown[] = []) {
  const api = {
    posts: vi.fn(async () => ({ items: knownPosts, total: knownPosts.length, nextCursor: null })),
    tags: vi.fn(async () => ({
      items: knownPosts.flatMap(
        value => (value as { metadata: { tags: { name: string; slug: string }[] } }).metadata.tags,
      ),
      total: knownPosts.length,
      nextCursor: null,
    })),
    source: vi.fn(async () => {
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
  render(
    <PublishAction
      documentId={id}
      title="中文文章"
      content={content}
      beforePublish={beforePublish}
      apiOverride={api as never}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: '发布到博客' }));
  return { api, beforePublish };
}
beforeEach(() => {
  sessionStorage.clear();
  mocks.cancel.mockReset().mockResolvedValue(undefined);
  mocks.generate.mockReset().mockRejectedValue(new Error('AI 暂时不可用'));
  mocks.GET.mockReset().mockResolvedValue({ data: { defaultModelId: null, connections: [] } });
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
it('keeps edits typed while AI is running and preserves an already published address', async () => {
  let finish!: (value: unknown) => void;
  mocks.generate.mockImplementation(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  const { api } = fixture({
    id: 'post',
    revision: 4,
    status: 'published',
    slug: 'fixed-address',
    metadata: {
      title: '原公开标题',
      slug: 'fixed-address',
      summary: '原摘要',
      tags: [],
      pinned: false,
      coverAssetId: null,
      downloadAssetIds: [],
    },
  });
  await screen.findByDisplayValue('原摘要');
  fireEvent.click(screen.getByRole('button', { name: 'AI 整理' }));
  fireEvent.change(screen.getByLabelText('摘要'), { target: { value: '我的手动修改' } });
  finish({ title: 'AI 标题', summary: 'AI 摘要', slug: 'changed', tags: [{ name: '架构', slug: 'architecture' }] });
  await screen.findByDisplayValue('AI 标题');
  expect(screen.getByLabelText('摘要')).toHaveValue('我的手动修改');
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  fireEvent.click(screen.getByRole('button', { name: '保存文章并预览' }));
  await waitFor(() => expect(api.savePost).toHaveBeenCalled());
  expect(api.savePost.mock.calls[0]?.[2]).toMatchObject({ slug: 'fixed-address', summary: '我的手动修改' });
});
it('retains usable defaults and reports AI failure without blocking preview', async () => {
  const { api } = fixture();
  await screen.findByDisplayValue('这是正在编辑的最新正文。');
  fireEvent.click(screen.getByRole('button', { name: 'AI 整理' }));
  await screen.findByText('AI 暂时不可用');
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  fireEvent.click(screen.getByRole('button', { name: '保存文章并预览' }));
  await waitFor(() => expect(api.savePost).toHaveBeenCalled());
});

it('cancels a possibly accepted AI request when closing after a network failure', async () => {
  fixture();
  await screen.findByText('AI 暂时不可用');
  mocks.cancel.mockClear();
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  await waitFor(() => expect(mocks.cancel).toHaveBeenCalledOnce());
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
  expect(screen.queryByRole('button', { name: '上传封面' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('公开标题'), { target: { value: '我检查过的标题' } });
  fireEvent.change(screen.getByLabelText('摘要'), { target: { value: '我检查过的摘要' } });
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  expect(screen.getByRole('button', { name: '上传封面' })).toBeInTheDocument();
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
  await screen.findByRole('heading', { name: '文章已发布' });
  expect(screen.getByRole('link', { name: /查看博客文章/ })).toHaveAttribute(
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
  await screen.findByRole('heading', { name: '文章已发布' });
  expect(screen.getByRole('link', { name: /查看博客文章/ })).toHaveAttribute(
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
  await screen.findByRole('heading', { name: '文章已发布' });
  expect(screen.getByLabelText('已发布文章网址')).toHaveValue('https://blog.example.test/blog/confirmed');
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
  await screen.findByRole('heading', { name: '文章已发布' });
  fireEvent.click(screen.getByRole('button', { name: '复制链接' }));
  await screen.findByText('无法复制，请选中网址手动复制。');
  expect(screen.getByLabelText('已发布文章网址')).toHaveAttribute('readonly');
  expect(screen.getByRole('button', { name: '完成' })).toBeEnabled();
  expect(screen.getByRole('heading', { name: '文章已发布' })).toBeInTheDocument();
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
  await screen.findByRole('heading', { name: '文章已发布' });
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
  expect(screen.getByRole('button', { name: '上传封面' })).toBeVisible();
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

it('deduplicates AI suggestions after baseline and catalog names resolve to the same canonical slug', async () => {
  mocks.generate.mockResolvedValue({
    title: 'AI 标题',
    summary: 'AI 摘要',
    slug: 'fixed-address',
    tags: [
      { name: '人工智能', slug: 'tag-chinese-ai' },
      { name: 'AI', slug: 'ai' },
    ],
  });
  const { api } = fixture(
    {
      id: 'post',
      revision: 4,
      status: 'published',
      slug: 'fixed-address',
      metadata: {
        title: '原公开标题',
        slug: 'fixed-address',
        summary: '原摘要',
        tags: [{ name: '人工智能', slug: 'ai' }],
        pinned: false,
        coverAssetId: null,
        downloadAssetIds: [],
      },
    },
    undefined,
    [{ id: 'known', metadata: { tags: [{ name: 'AI', slug: 'ai' }] } }],
  );
  await screen.findByDisplayValue('原摘要');
  await waitFor(() => expect(api.tags).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button', { name: 'AI 整理' }));
  await screen.findByDisplayValue('AI 标题');
  fireEvent.click(screen.getByRole('button', { name: '下一步' }));
  fireEvent.click(screen.getByRole('button', { name: '保存文章并预览' }));
  await waitFor(() => expect(api.savePost).toHaveBeenCalledOnce());
  const saved = api.savePost.mock.calls[0]?.[2] as { tags: { name: string; slug: string }[] };
  expect(saved.tags).toHaveLength(1);
  expect(saved.tags[0]).toMatchObject({ slug: 'ai' });
  expect(api.publish).not.toHaveBeenCalled();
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
