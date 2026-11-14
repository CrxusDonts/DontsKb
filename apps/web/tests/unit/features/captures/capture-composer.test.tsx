import { createBackendClient } from '@dontskb/api-client';
import type { AssetApi } from '../../../../src/features/assets/asset-api';
import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAuthSession } from '../../../../src/features/auth/auth-session';
import {
  CaptureRejectedError,
  type CaptureWriterApi,
  captureCreatedEvent,
  createCaptureWriterApi,
  UnknownOutcomeError,
} from '../../../../src/features/captures/capture-api';
import { CaptureComposer } from '../../../../src/features/captures/composing/capture-composer';
import { CaptureStore, newCaptureDraft } from '../../../../src/features/captures/composing/capture-store';

import { seedLegacyFrozenDraft } from './legacy-capture-draft';

const receipt = {
  captureId: 'capture',
  revision: 1,
  previewStatus: 'pending' as const,
  duplicateUrl: false,
  webPath: '/captures/capture',
};
const owner = { userId: 'fixture-user', workspaceId: 'fixture-workspace' };
const stores: CaptureStore[] = [];
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  vi.restoreAllMocks();
});
function setup(
  options: {
    create?: CaptureWriterApi['create'];
    upload?: AssetApi['upload'];
    store?: CaptureStore;
    pendingText?: { text: string; onApplied: () => void };
  } = {},
) {
  const store = options.store ?? new CaptureStore(`composer-${crypto.randomUUID()}`, owner);
  stores.push(store);
  const create = vi.fn<CaptureWriterApi['create']>(options.create ?? (async () => receipt));
  const onClose = vi.fn();
  const confirmLeave = vi.fn(async () => false);
  const view = render(
    <CaptureComposer
      open
      pendingText={options.pendingText}
      onClose={onClose}
      store={store}
      api={{
        create,
        get: async () => {
          throw new Error();
        },
      }}
      assetApi={{ upload: options.upload ?? vi.fn() }}
      confirmLeave={confirmLeave}
    />,
  );
  return {
    ...view,
    dialog:
      document.querySelectorAll<HTMLElement>('[data-slot=dialog-content]')[
        document.querySelectorAll('[data-slot=dialog-content]').length - 1
      ]!,
    store,
    create,
    onClose,
    confirmLeave,
  };
}
it('focuses input, persists before request and retries an unknown result with exactly the same payload', async () => {
  const create = vi
    .fn<CaptureWriterApi['create']>()
    .mockRejectedValueOnce(new UnknownOutcomeError())
    .mockResolvedValue(receipt);
  const view = setup({ create });
  const input = await screen.findByRole('textbox', { name: '收集内容' });
  await waitFor(() => expect(input).toHaveFocus());
  fireEvent.change(input, { target: { value: 'https://example.com' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByRole('button', { name: '重试保存' });
  expect((await view.store.latest())?.submission).toEqual(create.mock.calls[0]?.[0]);
  fireEvent.click(screen.getByRole('button', { name: '重试保存' }));
  await screen.findByText('内容已放进收集箱');
  expect(create.mock.calls[1]?.[0]).toEqual(create.mock.calls[0]?.[0]);
  expect(await view.store.latest()).toBeUndefined();
});
it('retains failed attachments and only saves text after explicit removal', async () => {
  const view = setup({
    upload: async () => {
      throw new Error('上传失败');
    },
  });
  const input = await screen.findByRole('textbox', { name: '收集内容' });
  fireEvent.change(input, { target: { value: '保留文字' } });
  fireEvent.click(screen.getByRole('button', { name: '标题、备注与图片' }));
  fireEvent.change(screen.getByLabelText('添加图片'), {
    target: { files: [new File(['a'], 'a.png', { type: 'image/png' })] },
  });
  await screen.findByRole('button', { name: '重试上传' });
  expect(view.create).not.toHaveBeenCalled();
  expect(input).toHaveValue('保留文字');
  fireEvent.click(screen.getByRole('button', { name: '仅保存文字和链接' }));
  await screen.findByText('内容已放进收集箱');
  expect(view.create.mock.calls[0]?.[0]).toMatchObject({ rawText: '保留文字', assetIds: [] });
});
it('waits for complete and retains the draft when closing is declined', async () => {
  let finish: ((value: never) => void) | undefined;
  const view = setup({
    upload: () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  });
  const input = await screen.findByRole('textbox', { name: '收集内容' });
  fireEvent.change(input, { target: { value: '图片' } });
  fireEvent.click(screen.getByRole('button', { name: '标题、备注与图片' }));
  fireEvent.change(screen.getByLabelText('添加图片'), {
    target: { files: [new File(['a'], 'a.png', { type: 'image/png' })] },
  });
  await screen.findByText('上传中…');
  await screen.findByText('图片上传完成后即可保存，也可以仅保存文字和链接。');
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '关闭收集' }));
  await waitFor(() => expect(view.confirmLeave).toHaveBeenCalled());
  expect(view.onClose).not.toHaveBeenCalled();
  await act(async () => finish?.({ id: 'asset' } as never));
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByText('内容已放进收集箱');
  expect(view.create.mock.calls[0]?.[0]?.assetIds).toEqual(['asset']);
});
it('restores draft content and refuses to edit an unsupported future draft', async () => {
  const store = new CaptureStore(`composer-${crypto.randomUUID()}`, owner);
  await store.save({ ...newCaptureDraft(owner), rawText: '恢复我' });
  const view = setup({ store });
  expect(await screen.findByRole('textbox', { name: '收集内容' })).toHaveValue('恢复我');
  view.unmount();
  const futureStore = new CaptureStore(`composer-${crypto.randomUUID()}`, owner);
  vi.spyOn(futureStore, 'latest').mockRejectedValue(new Error('草稿版本 999 暂不支持，原始草稿已保留。'));
  setup({ store: futureStore });
  await screen.findByText(/999/);
  expect(screen.queryByRole('textbox', { name: '收集内容' })).not.toBeInTheDocument();
});

it('persists input after debounce and does not announce intermediate saving state', async () => {
  let receiptResolve: ((value: typeof receipt) => void) | undefined;
  const view = setup({
    create: () =>
      new Promise(resolve => {
        receiptResolve = resolve;
      }),
  });
  fireEvent.change(await screen.findByRole('textbox', { name: '收集内容' }), { target: { value: '先保存本机' } });
  await waitFor(async () => expect((await view.store.latest())?.rawText).toBe('先保存本机'));
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByRole('button', { name: '保存中…' });
  expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent('');
  await waitFor(() => expect(receiptResolve).toBeDefined());
  await act(async () => receiptResolve?.(receipt));
  await screen.findByText('已保存到收集箱。');
});

it('keeps a pending request frozen through close and reopen, ignoring an older response', async () => {
  const store = new CaptureStore(`composer-${crypto.randomUUID()}`, owner);
  stores.push(store);
  let resolveReceipt: ((value: typeof receipt) => void) | undefined;
  const create = vi.fn<CaptureWriterApi['create']>(
    () =>
      new Promise(resolve => {
        resolveReceipt = resolve;
      }),
  );
  const api = {
    create,
    get: async () => {
      throw new Error();
    },
  };
  const onClose = vi.fn();
  const confirmLeave = async () => true;
  const assetApi = { upload: vi.fn() };
  const props = { onClose, confirmLeave, api, assetApi, store };
  const view = render(<CaptureComposer open {...props} />);
  fireEvent.change(await screen.findByRole('textbox', { name: '收集内容' }), { target: { value: '不可变请求' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  view.rerender(<CaptureComposer open={false} {...props} />);
  view.rerender(<CaptureComposer open {...props} />);
  await screen.findByRole('button', { name: '重试保存' });
  expect(screen.getByRole('textbox', { name: '收集内容' })).toHaveAttribute('readonly');
  await act(async () => resolveReceipt?.(receipt));
  expect(screen.getByRole('textbox', { name: '收集内容' })).toHaveValue('不可变请求');
  expect((await store.latest())?.submission).toEqual(create.mock.calls[0]?.[0]);
});

it('keeps locally newer content when an acknowledged older submission is cleaned up', async () => {
  const store = new CaptureStore(`composer-${crypto.randomUUID()}`, owner);
  let resolveReceipt: ((value: typeof receipt) => void) | undefined;
  const view = setup({
    store,
    create: () =>
      new Promise(resolve => {
        resolveReceipt = resolve;
      }),
  });
  fireEvent.change(await screen.findByRole('textbox', { name: '收集内容' }), { target: { value: '旧提交' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => expect(resolveReceipt).toBeDefined());
  const submitted = (await store.latest())!;
  await store.save({ ...submitted, rawText: '另一个标签页的新内容' });
  await act(async () => resolveReceipt?.(receipt));
  await screen.findByText('内容已放进收集箱');
  expect((await view.store.latest())?.rawText).toBe('另一个标签页的新内容');
});

it('retries while the closed session POST remains pending and ignores its later result', async () => {
  const store = new CaptureStore(`composer-${crypto.randomUUID()}`, owner);
  stores.push(store);
  const releases: ((value: typeof receipt) => void)[] = [];
  const create = vi.fn<CaptureWriterApi['create']>(() => new Promise(resolve => releases.push(resolve)));
  const props = {
    store,
    api: {
      create,
      get: async () => {
        throw new Error();
      },
    },
    assetApi: { upload: vi.fn() },
    onClose: vi.fn(),
  };
  const view = render(<CaptureComposer open {...props} />);
  fireEvent.change(await screen.findByRole('textbox', { name: '收集内容' }), { target: { value: '同一请求' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
  view.rerender(<CaptureComposer open={false} {...props} />);
  view.rerender(<CaptureComposer open {...props} />);
  fireEvent.click(await screen.findByRole('button', { name: '重试保存' }));
  await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  expect(create.mock.calls[1]?.[0]).toEqual(create.mock.calls[0]?.[0]);
  await act(async () => releases[0]?.(receipt));
  expect(screen.getByRole('button', { name: '保存中…' })).toBeDisabled();
  expect(await store.latest()).toBeDefined();
  await act(async () => releases[1]?.(receipt));
  await screen.findByText('内容已放进收集箱');
  expect(await store.latest()).toBeUndefined();
});

it('forks two composers sharing one draft without changing either operation body', async () => {
  const name = `composer-shared-${crypto.randomUUID()}`;
  const storeA = new CaptureStore(name, owner);
  const storeB = new CaptureStore(name, owner);
  const base = await storeA.save({ ...newCaptureDraft(owner), rawText: '共同起点' });
  const first = setup({
    store: storeA,
    create: async () => {
      throw new UnknownOutcomeError();
    },
  });
  const second = setup({
    store: storeB,
    create: async () => {
      throw new UnknownOutcomeError();
    },
  });
  await waitFor(() => expect(first.dialog.querySelector('textarea')).toHaveValue('共同起点'));
  await waitFor(() => expect(second.dialog.querySelector('textarea')).toHaveValue('共同起点'));
  fireEvent.change(first.dialog.querySelector('textarea')!, { target: { value: '标签 A 保留' } });
  fireEvent.change(second.dialog.querySelector('textarea')!, { target: { value: '标签 B 保留' } });
  fireEvent.click(within(first.dialog).getByRole('button', { name: '保存', hidden: true }));
  await within(first.dialog).findByRole('button', { name: '重试保存', hidden: true });
  fireEvent.click(within(second.dialog).getByRole('button', { name: '保存', hidden: true }));
  await within(second.dialog).findByRole('button', { name: '重试保存', hidden: true });
  const bodyA = first.create.mock.calls[0]![0];
  const bodyB = second.create.mock.calls[0]![0];
  expect(bodyA.rawText).toBe('标签 A 保留');
  expect(bodyB.rawText).toBe('标签 B 保留');
  expect(bodyA.clientOperationId).toBe(base.clientOperationId);
  expect(bodyB.clientOperationId).not.toBe(bodyA.clientOperationId);
  expect((await storeA.get(base.id))?.submission).toEqual(bodyA);
  expect((await storeB.latest())?.submission).toEqual(bodyB);
  fireEvent.click(within(first.dialog).getByRole('button', { name: '重试保存', hidden: true }));
  fireEvent.click(within(second.dialog).getByRole('button', { name: '重试保存', hidden: true }));
  await waitFor(() => expect(first.create).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(second.create).toHaveBeenCalledTimes(2));
  expect(first.create.mock.calls[1]![0]).toEqual(bodyA);
  expect(second.create.mock.calls[1]![0]).toEqual(bodyB);
});

it('rebases its own debounce checkpoints without forking or changing operation identity', async () => {
  const view = setup({
    create: async () => {
      throw new UnknownOutcomeError();
    },
  });
  const input = await screen.findByRole('textbox', { name: '收集内容' });
  fireEvent.change(input, { target: { value: '第一版' } });
  await waitFor(async () => expect((await view.store.latest())?.rawText).toBe('第一版'));
  const first = (await view.store.latest())!;
  fireEvent.change(input, { target: { value: '第二版' } });
  await waitFor(async () => expect((await view.store.get(first.id))?.rawText).toBe('第二版'));
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByRole('button', { name: '重试保存' });
  expect(view.create.mock.calls[0]![0]).toMatchObject({
    clientOperationId: first.clientOperationId,
    rawText: '第二版',
  });
  expect((await view.store.latest())?.id).toBe(first.id);
});

it('does not expose the previous session input while reopening recovery is pending', async () => {
  const store = new CaptureStore(`composer-${crypto.randomUUID()}`, owner);
  stores.push(store);
  await store.save({ ...newCaptureDraft(owner), rawText: '之前草稿' });
  const props = { store, onClose: vi.fn(), api: { create: vi.fn(), get: vi.fn() }, assetApi: { upload: vi.fn() } };
  const view = render(<CaptureComposer open {...props} />);
  await screen.findByDisplayValue('之前草稿');
  view.rerender(<CaptureComposer open={false} {...props} />);
  vi.spyOn(store, 'latest').mockImplementation(() => new Promise(() => {}));
  view.rerender(<CaptureComposer open {...props} />);
  expect(screen.queryByRole('textbox', { name: '收集内容' })).not.toBeInTheDocument();
});

it('retires a rejected frozen request so successful correction never restores the rejected input', async () => {
  const create = vi
    .fn<CaptureWriterApi['create']>()
    .mockRejectedValueOnce(new CaptureRejectedError('请修正内容'))
    .mockResolvedValue(receipt);
  const view = setup({ create });
  fireEvent.change(await screen.findByRole('textbox', { name: '收集内容' }), { target: { value: '被拒绝的输入' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByText('请修正内容');
  await waitFor(() => expect(screen.getByRole('textbox', { name: '收集内容' })).not.toHaveAttribute('readonly'));
  fireEvent.change(screen.getByRole('textbox', { name: '收集内容' }), { target: { value: '修正后的输入' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByText('内容已放进收集箱');
  expect(create.mock.calls[1]![0].clientOperationId).not.toBe(create.mock.calls[0]![0].clientOperationId);
  expect(await view.store.latest()).toBeUndefined();
  view.unmount();
  setup({ store: view.store });
  expect(await screen.findByRole('textbox', { name: '收集内容' })).toHaveValue('');
});

it('retains the retry draft when a previous session cleanup resumes after reopening', async () => {
  const store = new CaptureStore(`composer-${crypto.randomUUID()}`, owner);
  stores.push(store);
  let releaseCleanup: (() => void) | undefined;
  const nativeClear = store.clearIfUnchanged.bind(store);
  vi.spyOn(store, 'clearIfUnchanged').mockImplementation(async (...args) => {
    await new Promise<void>(resolve => {
      releaseCleanup = resolve;
    });
    return nativeClear(...args);
  });
  const create = vi
    .fn<CaptureWriterApi['create']>()
    .mockResolvedValueOnce(receipt)
    .mockRejectedValue(new UnknownOutcomeError());
  const props = { store, onClose: vi.fn(), api: { create, get: vi.fn() }, assetApi: { upload: vi.fn() } };
  const view = render(<CaptureComposer open {...props} />);
  fireEvent.change(await screen.findByRole('textbox', { name: '收集内容' }), { target: { value: '清理中仍保留' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => expect(releaseCleanup).toBeDefined());
  view.rerender(<CaptureComposer open={false} {...props} />);
  view.rerender(<CaptureComposer open {...props} />);
  fireEvent.click(await screen.findByRole('button', { name: '重试保存' }));
  await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  await screen.findByRole('button', { name: '重试保存' });
  await act(async () => releaseCleanup?.());
  expect((await store.latest())?.submission).toEqual(create.mock.calls[1]![0]);
  view.rerender(<CaptureComposer open={false} {...props} />);
  view.rerender(<CaptureComposer open {...props} />);
  expect(await screen.findByRole('button', { name: '重试保存' })).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: '收集内容' })).toHaveValue('清理中仍保留');
});

it.each(['reupload', 'text-only'])(
  'recovers an authoritative stale asset via %s and never restores its old frozen request',
  async recovery => {
    const requests: unknown[] = [];
    const transport = vi.fn<typeof fetch>(async input => {
      requests.push(await (input as Request).json());
      return requests.length === 1
        ? new Response(JSON.stringify({ code: 'not_found', desc: 'Asset not found', data: null }), {
            status: 404,
            headers: { 'Content-Type': 'application/problem+json' },
          })
        : Response.json({
            code: 'success',
            desc: '成功',
            data: {
              id: receipt.captureId,
              kind: 'note',
              source: 'web',
              rawText: 'Original',
              sourceUrl: null,
              userTitle: null,
              note: null,
              displayTitle: 'Original',
              assetIds: [],
              organizationState: 'pending',
              archivedFrom: null,
              revision: receipt.revision,
              trashedAt: null,
              createdAt: '2026-11-07T00:00:00Z',
              updatedAt: '2026-11-07T00:00:00Z',
              linkedDocuments: [],
            },
          });
    });
    const writer = createCaptureWriterApi(createBackendClient('https://kb.test', transport));
    const upload = vi
      .fn<AssetApi['upload']>()
      .mockResolvedValueOnce({ id: 'stale' } as Awaited<ReturnType<AssetApi['upload']>>)
      .mockResolvedValueOnce({ id: 'fresh' } as Awaited<ReturnType<AssetApi['upload']>>);
    const view = setup({ create: writer.create, upload });
    fireEvent.change(await screen.findByRole('textbox', { name: '收集内容' }), { target: { value: '保留我的想法' } });
    fireEvent.click(screen.getByRole('button', { name: '标题、备注与图片' }));
    const file = new File(['original pixels'], 'idea.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('添加图片'), { target: { files: [file] } });
    await screen.findByText('已上传 1 张图片');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText(/附件已失效，可重新上传/);
    const rejected = await view.store.latest();
    expect(rejected?.submission).toBeUndefined();
    expect(rejected?.assetIds).toEqual([]);
    expect(rejected?.uploads[0]?.status).toBe('failed');
    expect(rejected?.uploads[0]?.file).toBeDefined();
    if (recovery === 'reupload') {
      fireEvent.click(screen.getByRole('button', { name: '重试上传' }));
      await screen.findByText('已上传 1 张图片');
      expect(upload.mock.calls[1]?.[0]).toBe(file);
      fireEvent.click(screen.getByRole('button', { name: '保存' }));
    } else fireEvent.click(screen.getByRole('button', { name: '仅保存文字和链接' }));
    await screen.findByText('内容已放进收集箱');
    const [first, next] = requests as { clientOperationId: string; assetIds: string[] }[];
    expect(next?.clientOperationId).not.toBe(first?.clientOperationId);
    expect(next?.assetIds).toEqual(recovery === 'reupload' ? ['fresh'] : []);
    expect(await view.store.latest()).toBeUndefined();
    view.unmount();
    setup({ store: view.store });
    expect(await screen.findByRole('textbox', { name: '收集内容' })).toHaveValue('');
    expect(screen.queryByRole('button', { name: '重试保存' })).not.toBeInTheDocument();
  },
);

it('requires explicit text-only recovery for a legacy expired upload whose File was not retained', async () => {
  const store = new CaptureStore(`legacy-${crypto.randomUUID()}`, owner);
  await store.save({ ...newCaptureDraft(owner), rawText: '旧草稿文字', assetIds: ['expired'] });
  const writer = createCaptureWriterApi(
    createBackendClient(
      'https://kb.test',
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ code: 'not_found', desc: 'Asset not found', data: null }), {
            status: 404,
            headers: { 'Content-Type': 'application/problem+json' },
          }),
        )
        .mockResolvedValue(
          Response.json({
            code: 'success',
            desc: '成功',
            data: {
              id: receipt.captureId,
              kind: 'note',
              source: 'web',
              rawText: 'Original',
              sourceUrl: null,
              userTitle: null,
              note: null,
              displayTitle: 'Original',
              assetIds: [],
              organizationState: 'pending',
              archivedFrom: null,
              revision: receipt.revision,
              trashedAt: null,
              createdAt: '2026-11-07T00:00:00Z',
              updatedAt: '2026-11-07T00:00:00Z',
              linkedDocuments: [],
            },
          }),
        ),
    ),
  );
  const view = setup({ store, create: writer.create });
  fireEvent.click(await screen.findByRole('button', { name: /^保存$/ }));
  await screen.findByText(/附件已失效/);
  expect(screen.getByRole('button', { name: /^保存$/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '仅保存文字和链接' }));
  await screen.findByText('内容已放进收集箱');
  expect(view.create.mock.calls[1]?.[0].assetIds).toEqual([]);
});

it.each([
  { count: 1, recovery: 'remove' },
  { count: 2, recovery: 'replace' },
  { count: 2, recovery: 'text-only' },
])(
  'keeps $count unresolved legacy assets after new File retry and reopen until explicit $recovery',
  async ({ count, recovery }) => {
    const store = new CaptureStore(`mixed-legacy-${crypto.randomUUID()}`, owner);
    const legacy = Array.from({ length: count }, (_, index) => `legacy-${index}`);
    const file = new File(['new image'], 'new.png', { type: 'image/png' });
    await store.save({
      ...newCaptureDraft(owner),
      rawText: '混合旧附件和新图片',
      assetIds: [...legacy, 'uploaded-new'],
      completedUploads: [{ id: 'new-file', assetId: 'uploaded-new', file }],
    });
    let calls = 0;
    const writer = createCaptureWriterApi(
      createBackendClient('https://kb.test', async () =>
        ++calls === 1
          ? new Response(JSON.stringify({ code: 'not_found', desc: 'Asset not found', data: null }), {
              status: 404,
              headers: { 'Content-Type': 'application/problem+json' },
            })
          : Response.json({
              code: 'success',
              desc: '成功',
              data: {
                id: receipt.captureId,
                kind: 'note',
                source: 'web',
                rawText: 'Original',
                sourceUrl: null,
                userTitle: null,
                note: null,
                displayTitle: 'Original',
                assetIds: [],
                organizationState: 'pending',
                archivedFrom: null,
                revision: receipt.revision,
                trashedAt: null,
                createdAt: '2026-11-07T00:00:00Z',
                updatedAt: '2026-11-07T00:00:00Z',
                linkedDocuments: [],
              },
            }),
      ),
    );
    let uploadCount = 0;
    const upload: AssetApi['upload'] = async () =>
      ({ id: `fresh-${++uploadCount}` }) as Awaited<ReturnType<AssetApi['upload']>>;
    const first = setup({ store, create: writer.create, upload });
    fireEvent.click(await screen.findByRole('button', { name: /^保存$/ }));
    await screen.findByText(/附件已失效/);
    const oldOperation = first.create.mock.calls[0]![0].clientOperationId;
    fireEvent.click(screen.getByRole('button', { name: '重试上传' }));
    await screen.findByText('已上传 1 张图片');
    expect(screen.getByRole('button', { name: /^保存$/ })).toBeDisabled();
    await waitFor(async () => expect((await store.latest())?.assetIds).toEqual(['fresh-1']));
    expect((await store.latest())?.unresolvedAssetIds).toEqual(legacy);
    first.unmount();
    const next = setup({ store, create: writer.create, upload });
    await screen.findByText('已上传 1 张图片');
    expect(screen.getByRole('button', { name: /^保存$/ })).toBeDisabled();
    expect(screen.getAllByRole('button', { name: /移除失效附件/ })).toHaveLength(count);
    if (recovery === 'text-only') fireEvent.click(screen.getByRole('button', { name: '仅保存文字和链接' }));
    else {
      for (let index = 0; index < count; index++) {
        if (recovery === 'remove') fireEvent.click(screen.getAllByRole('button', { name: /移除失效附件/ })[0]!);
        else {
          fireEvent.change(screen.getAllByLabelText(/选择图片替换失效附件/)[0]!, {
            target: { files: [new File([`replacement ${index}`], `replacement-${index}.png`, { type: 'image/png' })] },
          });
          await screen.findByText(`已上传 ${index + 2} 张图片`);
        }
        if (index < count - 1) expect(screen.getByRole('button', { name: /^保存$/ })).toBeDisabled();
      }
      fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));
    }
    await screen.findByText('内容已放进收集箱');
    expect(calls).toBe(2);
    const body = next.create.mock.calls[0]![0];
    expect(body.clientOperationId).not.toBe(oldOperation);
    expect(body.assetIds).toEqual(
      recovery === 'text-only'
        ? []
        : Array.from({ length: recovery === 'replace' ? count + 1 : 1 }, (_, index) => `fresh-${index + 1}`),
    );
    expect(await store.latest()).toBeUndefined();
  },
);

it.each(['initial', 'asset-recovery', 'unresolved-empty'] as const)(
  'two composers checkpoint historical %s frozen input without resurrecting the acknowledged request',
  async algorithm => {
    const name = `historical-composers-${crypto.randomUUID()}`;
    const legacy = await seedLegacyFrozenDraft(name, algorithm);
    const storeA = new CaptureStore(name, owner),
      storeB = new CaptureStore(name, owner);
    const first = setup({ store: storeA });
    const second = setup({ store: storeB });
    await within(first.dialog).findByRole('button', { name: '重试保存', hidden: true });
    await within(second.dialog).findByRole('button', { name: '重试保存', hidden: true });
    fireEvent.click(within(first.dialog).getByRole('button', { name: '重试保存', hidden: true }));
    await within(first.dialog).findByText('内容已放进收集箱');
    expect(await storeA.latest()).toBeUndefined();
    second.confirmLeave.mockResolvedValue(true);
    fireEvent.click(within(second.dialog).getByRole('button', { name: '关闭收集', hidden: true }));
    await waitFor(() => expect(second.onClose).toHaveBeenCalledOnce());
    expect(await storeB.latest()).toBeUndefined();
    expect(second.create).not.toHaveBeenCalled();
    expect(first.create.mock.calls[0]?.[0].clientOperationId).toBe(legacy.clientOperationId);
  },
);

function replacementSession() {
  const storage = new Map<string, string>();
  const dependencies = {
    storage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
    },
    now: Date.now,
    apiOrigin: 'https://kb.test',
    lock: async <T,>(run: () => Promise<T>) => run(),
    fetch: async () =>
      Response.json({
        code: 'success',
        desc: '成功',
        data: {
          tokenType: 'Bearer',
          token: 'fixture-opaque',
          expiresAt: '2099-01-01T00:00:00Z',
          user: { id: 'fixture-user', username: 'alice' },
        },
      }),
  };
  const session = createAuthSession(dependencies);
  return { session, replace: () => createAuthSession(dependencies).signIn('b@example.test', 'fixture') };
}
it('fences submission immediately on account replacement before React cleanup runs', async () => {
  const { session, replace } = replacementSession();
  await session.signIn('a@example.test', 'fixture');
  const store = new CaptureStore(`identity-submit-${crypto.randomUUID()}`, owner);
  stores.push(store);
  const create = vi.fn(async () => receipt);
  render(<CaptureComposer open onClose={() => {}} store={store} session={session} api={{ create, get: vi.fn() }} />);
  fireEvent.change(await screen.findByRole('textbox', { name: '收集内容' }), { target: { value: 'private A' } });
  await act(async () => {
    await replace();
    session.handleStorageChange();
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
  });
  await new Promise(resolve => setTimeout(resolve, 30));
  expect(create).not.toHaveBeenCalled();
  expect((await store.latest())?.rawText).toBe('private A');
});
it('ignores a late detail fetch after account replacement instead of repopulating private caches', async () => {
  const { session, replace } = replacementSession();
  await session.signIn('a@example.test', 'fixture');
  const store = new CaptureStore(`identity-detail-${crypto.randomUUID()}`, owner);
  stores.push(store);
  let release: (() => void) | undefined;
  const get = vi.fn(
    () =>
      new Promise<never>((_, reject) => {
        release = () => reject(new Error('late'));
      }),
  );
  const notified = vi.fn();
  window.addEventListener(captureCreatedEvent, notified);
  try {
    render(
      <CaptureComposer
        open
        onClose={() => {}}
        store={store}
        session={session}
        api={{ create: async () => receipt, get }}
      />,
    );
    fireEvent.change(await screen.findByRole('textbox', { name: '收集内容' }), { target: { value: 'private A' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText('内容已放进收集箱');
    await act(async () => {
      await replace();
      session.handleStorageChange();
      release?.();
    });
    expect(notified).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener(captureCreatedEvent, notified);
  }
});

it('keeps upload bytes with the original owner and ignores upload completion after replacement', async () => {
  const { session, replace } = replacementSession();
  await session.signIn('a@example.test', 'fixture');
  const name = `identity-upload-${crypto.randomUUID()}`;
  const store = new CaptureStore(name, owner);
  const other = new CaptureStore(name, { userId: 'other', workspaceId: owner.workspaceId });
  stores.push(store, other);
  let finish: ((asset: Awaited<ReturnType<AssetApi['upload']>>) => void) | undefined;
  let signal: AbortSignal | undefined;
  render(
    <CaptureComposer
      open
      onClose={() => {}}
      store={store}
      session={session}
      assetApi={{
        upload: async (_file, abortSignal) => {
          signal = abortSignal;
          return new Promise(resolve => {
            finish = resolve;
          });
        },
      }}
    />,
  );
  fireEvent.change(await screen.findByRole('textbox', { name: '收集内容' }), { target: { value: 'private upload' } });
  fireEvent.click(screen.getByRole('button', { name: '标题、备注与图片' }));
  fireEvent.change(screen.getByLabelText('添加图片'), {
    target: { files: [new File(['private'], 'private.png', { type: 'image/png' })] },
  });
  await waitFor(() => expect(finish).toBeDefined());
  await act(async () => {
    await replace();
    session.handleStorageChange();
    finish?.({ id: 'late-asset' } as Awaited<ReturnType<AssetApi['upload']>>);
  });
  expect(signal?.aborted).toBe(true);
  await waitFor(async () => expect((await store.latest())?.uploads).toHaveLength(1));
  expect((await store.latest())?.assetIds).toEqual([]);
  expect(await other.latest()).toBeUndefined();
});

it.each([true, false])(
  'ignores an old close confirmation (%s) after reopening without unlocking the new close',
  async approved => {
    const store = new CaptureStore(`close-generation-${crypto.randomUUID()}`, owner);
    stores.push(store);
    await store.save({ ...newCaptureDraft(owner), rawText: '保留到下一次打开' });
    vi.spyOn(store, 'save').mockImplementation(async draft => draft);
    let finishOld!: (value: boolean) => void;
    let finishNew!: (value: boolean) => void;
    const confirmLeave = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<boolean>(resolve => {
            finishOld = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<boolean>(resolve => {
            finishNew = resolve;
          }),
      )
      .mockResolvedValue(false);
    const onClose = vi.fn();
    const props = { store, confirmLeave, onClose };
    const view = render(<CaptureComposer open {...props} />);
    await screen.findByRole('textbox', { name: '收集内容' });
    fireEvent.click(screen.getByRole('button', { name: '关闭收集' }));
    expect(confirmLeave).toHaveBeenCalledTimes(1);
    view.rerender(<CaptureComposer open={false} {...props} />);
    view.rerender(<CaptureComposer open {...props} />);
    expect(await screen.findByRole('textbox', { name: '收集内容' })).toHaveValue('保留到下一次打开');
    fireEvent.click(screen.getByRole('button', { name: '关闭收集' }));
    expect(confirmLeave).toHaveBeenCalledTimes(2);
    await act(async () => {
      finishOld(approved);
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '收集' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '关闭收集' }));
    expect(confirmLeave).toHaveBeenCalledTimes(2);
    await act(async () => {
      finishNew(true);
    });
    expect(onClose).toHaveBeenCalledOnce();
  },
);

it('does not close a new owner dialog when the old owner draft checkpoint settles late', async () => {
  const storeA = new CaptureStore(`close-owner-a-${crypto.randomUUID()}`, owner);
  const storeB = new CaptureStore(`close-owner-b-${crypto.randomUUID()}`, {
    userId: 'other',
    workspaceId: owner.workspaceId,
  });
  stores.push(storeA, storeB);
  await storeA.save({ ...newCaptureDraft(storeA.owner), rawText: '原账号内容' });
  await storeB.save({ ...newCaptureDraft(storeB.owner), rawText: '新账号内容' });
  let finishSave!: () => void;
  const saving = new Promise<void>(resolve => {
    finishSave = resolve;
  });
  const save = vi.spyOn(storeA, 'save').mockImplementation(async draft => {
    await saving;
    return draft;
  });
  const onClose = vi.fn();
  const props = { onClose, confirmLeave: async () => true };
  const view = render(<CaptureComposer open store={storeA} {...props} />);
  await screen.findByRole('textbox', { name: '收集内容' });
  fireEvent.click(screen.getByRole('button', { name: '关闭收集' }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  // Replacing the owner session unmounts A; its late onClose must not dismiss B.
  view.rerender(<CaptureComposer key="other-owner" open store={storeB} {...props} />);
  expect(await screen.findByRole('textbox', { name: '收集内容' })).toHaveValue('新账号内容');
  await act(async () => {
    finishSave();
  });
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog', { name: '收集' })).toBeVisible();
  expect(screen.getByRole('textbox', { name: '收集内容' })).toHaveValue('新账号内容');
});

it('keeps existing draft until the user explicitly appends native capture text', async () => {
  const applied = vi.fn();
  const view = setup({ pendingText: { text: 'Native selection', onApplied: applied } });
  const input = await screen.findByRole('textbox', { name: '收集内容' });
  fireEvent.change(input, { target: { value: 'Existing draft' } });
  expect(input).toHaveValue('Existing draft');
  expect(view.create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '追加到收集内容' }));
  expect(input).toHaveValue('Existing draft\n\nNative selection');
  expect(applied).toHaveBeenCalledOnce();
  expect(view.create).not.toHaveBeenCalled();
});
