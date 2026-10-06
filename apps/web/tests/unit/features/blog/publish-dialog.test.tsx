import type { EditorDocument } from '@dontskb/editor';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { PublishAction } from '../../../../src/features/blog/publish-dialog';
const mocks = vi.hoisted(() => ({ generate: vi.fn(), cancel: vi.fn(), GET: vi.fn() }));
vi.mock('../../../../src/app/providers', () => ({ useApiClient: () => mocks }));
vi.mock('../../../../src/features/blog/blog-metadata-assistant', () => ({
  BlogMetadataAssistant: class {
    generate = mocks.generate;
    cancel = mocks.cancel;
  },
}));
vi.mock('../../../../src/features/assets/asset-content', () => ({
  useProtectedImage: () => ({ url: undefined, onError: vi.fn() }),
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
function fixture(post: unknown = null) {
  const api = {
    source: vi.fn(async () => ({ origin: 'https://blog.example.test', post, sourceRevision: 2 })),
    savePost: vi.fn(async (_documentId: string, _baseRevision: number, _metadata: unknown) => ({
      id: 'post',
      revision: 1,
    })),
    prepare: vi.fn(async () => ({ id: 'preview', warnings: [] })),
    publish: vi.fn(),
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
  fireEvent.click(screen.getByRole('button', { name: '发布为博客' }));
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
  const button = screen.getByRole('button', { name: '保存文章并预览' });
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
  fireEvent.click(screen.getByRole('button', { name: '保存文章并预览' }));
  await waitFor(() => expect(api.savePost).toHaveBeenCalled());
  expect(api.savePost.mock.calls[0]?.[2]).toMatchObject({ slug: 'fixed-address', summary: '我的手动修改' });
});
it('retains usable defaults and reports AI failure without blocking preview', async () => {
  const { api } = fixture();
  await screen.findByDisplayValue('这是正在编辑的最新正文。');
  fireEvent.click(screen.getByRole('button', { name: 'AI 整理' }));
  await screen.findByText('AI 暂时不可用');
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
