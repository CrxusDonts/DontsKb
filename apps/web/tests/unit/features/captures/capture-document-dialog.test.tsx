import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Capture } from '../../../../src/features/captures/capture-api';
import {
  type CaptureDocumentApi,
  DocumentCreateUnknown,
  type DocumentPreview,
} from '../../../../src/features/captures/workflow/capture-document-api';
import {
  CaptureDocumentContent,
  CaptureDocumentDialog,
} from '../../../../src/features/captures/workflow/capture-document-dialog';

vi.mock('@tanstack/react-router', () => ({ useRouter: () => undefined }));
vi.mock('../../../../src/features/auth/logout-button', () => ({ useLogoutDeparture: () => () => () => {} }));
vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
const capture = { id: '11111111-1111-4111-8111-111111111111', revision: 1, displayTitle: '搜索参考' } as Capture;
const preview: DocumentPreview = {
  captureId: capture.id,
  captureRevision: 1,
  title: '搜索参考',
  markdown: '## 原始输入\n\n保留原文',
  parentId: null,
  sourceUrl: null,
  digest: 'a'.repeat(64),
  clientOperationId: '22222222-2222-4222-8222-222222222222',
};
function setup(overrides: Partial<CaptureDocumentApi> = {}, mode: 'create' | 'link' = 'create') {
  const api: CaptureDocumentApi = {
    pages: vi.fn(async () => [
      { id: 'page1', title: '第一页面' },
      { id: 'page2', title: '第二页面' },
    ]),
    preview: vi.fn(async () => preview),
    create: vi.fn(async () => ({
      captureId: capture.id,
      documentId: 'new-page',
      captureRevision: 2,
      webPath: '/documents/new-page',
    })),
    link: vi.fn(async () => []),
    unlink: vi.fn(async () => []),
    ...overrides,
  };
  const props = { capture, mode, onClose: vi.fn(), onCreated: vi.fn(), onLinked: vi.fn(), api };
  return { api, props, ...render(<CaptureDocumentDialog {...props} />) };
}
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});
afterEach(() => vi.restoreAllMocks());
describe('capture document dialog', () => {
  it('requires a read-only preview, invalidates it on title or revision changes, and keeps the capture on success', async () => {
    const { api, props, rerender } = setup();
    await waitFor(() => expect(screen.getByRole('combobox', { name: '目标父页面' })).not.toBeDisabled());
    expect(screen.queryByRole('button', { name: '创建页面' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '生成预览' }));
    await screen.findByText(/保留原文/);
    expect(screen.queryByRole('textbox', { name: '内容预览' })).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: '页面标题' }), { target: { value: '新标题' } });
    expect(screen.queryByRole('button', { name: '创建页面' })).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: '页面标题' }), { target: { value: '搜索参考' } });
    rerender(<CaptureDocumentDialog {...props} capture={{ ...capture, revision: 2 }} />);
    expect(screen.queryByRole('button', { name: '创建页面' })).toBeNull();
    rerender(<CaptureDocumentDialog {...props} />);
    fireEvent.click(screen.getByRole('button', { name: '创建页面' }));
    await screen.findByRole('link', { name: '打开新页面' });
    expect(api.create).toHaveBeenCalledWith(capture.id, preview);
    expect(props.onCreated).toHaveBeenCalledOnce();
    expect(props.onClose).not.toHaveBeenCalled();
  });
  it('freezes a lost-response operation and retries the exact preview without regenerating', async () => {
    const create = vi.fn().mockRejectedValueOnce(new DocumentCreateUnknown('未知结果')).mockResolvedValueOnce({
      captureId: capture.id,
      documentId: 'new',
      captureRevision: 2,
      webPath: '/documents/new',
    });
    const { api } = setup({ create });
    await waitFor(() => expect(screen.getByRole('combobox', { name: '目标父页面' })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: '生成预览' }));
    fireEvent.click(await screen.findByRole('button', { name: '创建页面' }));
    await screen.findByRole('button', { name: '重试确认创建结果' });
    expect(screen.getByRole('textbox', { name: '页面标题' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '重试确认创建结果' }));
    await screen.findByRole('link', { name: '打开新页面' });
    expect(create.mock.calls[0]).toEqual(create.mock.calls[1]);
    expect(api.preview).toHaveBeenCalledOnce();
  });
  it('searches and associates multiple selected pages in a single request', async () => {
    const { api, props } = setup({}, 'link');
    await screen.findByLabelText('第一页面');
    fireEvent.click(screen.getByLabelText('第一页面'));
    fireEvent.change(screen.getByRole('textbox', { name: '搜索页面' }), { target: { value: '第二' } });
    expect(screen.queryByLabelText('第一页面')).toBeNull();
    fireEvent.click(screen.getByLabelText('第二页面'));
    fireEvent.click(screen.getByRole('button', { name: '关联 2 个页面' }));
    await waitFor(() => expect(api.link).toHaveBeenCalledWith(capture.id, ['page1', 'page2']));
    expect(props.onClose).toHaveBeenCalledOnce();
  });
  it('renders literal entity text and repeated codec hard breaks in the read-only preview', async () => {
    setup({
      preview: vi.fn(async () => ({ ...preview, markdown: '## 原始输入\n\n&lt;br&gt; &amp;amp;<br><br>中文<br>' })),
    });
    await waitFor(() => expect(screen.getByRole('combobox', { name: '目标父页面' })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: '生成预览' }));
    const text = await screen.findByText('<br> &amp;中文');
    expect(text.tagName).toBe('P');
    expect(text.querySelectorAll('br')).toHaveLength(3);
    expect(screen.getAllByRole('heading', { name: '原始输入' })).toHaveLength(1);
  });
});

it('reviews structured AI drafts without flattening lists or loading remote media', () => {
  render(
    <CaptureDocumentContent
      markdown={
        '## 主题\n\n- **第一条**\n- 第二条\n\n1. 第一步\n2. 第二步\n\n```ts\nconst value = 1;\n```\n\n![远程图片](https://remote.test/private.png)\n\n[有效来源](https://source.test/a)'
      }
    />,
  );
  expect(screen.getAllByRole('list')).toHaveLength(2);
  expect(screen.getAllByRole('listitem')).toHaveLength(4);
  expect(screen.getByText('const value = 1;')).toBeVisible();
  expect(screen.getByRole('link', { name: '有效来源' })).toHaveAttribute('href', 'https://source.test/a');
  expect(screen.queryByRole('img')).toBeNull();
});

it('keeps the kit dialog open when closing an unknown single-card creation', async () => {
  const { props } = setup({
    create: vi.fn(async () => {
      throw new DocumentCreateUnknown('未知结果');
    }),
  });
  await waitFor(() => expect(screen.getByRole('combobox', { name: '目标父页面' })).not.toBeDisabled());
  fireEvent.click(screen.getByRole('button', { name: '生成预览' }));
  fireEvent.click(await screen.findByRole('button', { name: '创建页面' }));
  await screen.findByRole('button', { name: '重试确认创建结果' });
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  await screen.findByText('请先用原预览确认创建结果，再离开。');
  expect(props.onClose).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog', { name: '整理成页面' })).toBeVisible();
});
