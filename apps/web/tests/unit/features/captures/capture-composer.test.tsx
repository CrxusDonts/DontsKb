import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type CaptureWriterApi, UnknownOutcomeError } from '../../../../src/features/captures/capture-api';
import { CaptureComposer } from '../../../../src/features/captures/capture-composer';
import { CaptureStore, newCaptureDraft } from '../../../../src/features/captures/capture-store';

const receipt = {
  captureId: 'capture',
  revision: 1,
  previewStatus: 'pending' as const,
  duplicateUrl: false,
  webPath: '/captures/capture',
};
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
  options: { create?: CaptureWriterApi['create']; upload?: () => Promise<never>; store?: CaptureStore } = {},
) {
  const store = options.store ?? new CaptureStore(`composer-${crypto.randomUUID()}`);
  stores.push(store);
  const create = vi.fn(options.create ?? (async () => receipt));
  const onClose = vi.fn();
  const confirmLeave = vi.fn(async () => false);
  const view = render(
    <CaptureComposer
      open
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
  return { ...view, store, create, onClose, confirmLeave };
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
  await screen.findByRole('button', { name: '已保存' });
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
  fireEvent.click(screen.getByRole('button', { name: '更多' }));
  fireEvent.change(screen.getByLabelText('添加图片'), {
    target: { files: [new File(['a'], 'a.png', { type: 'image/png' })] },
  });
  await screen.findByRole('button', { name: '重试上传' });
  expect(view.create).not.toHaveBeenCalled();
  expect(input).toHaveValue('保留文字');
  fireEvent.click(screen.getByRole('button', { name: '仅保存文字和链接' }));
  await screen.findByRole('button', { name: '已保存' });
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
  fireEvent.click(screen.getByRole('button', { name: '更多' }));
  fireEvent.change(screen.getByLabelText('添加图片'), {
    target: { files: [new File(['a'], 'a.png', { type: 'image/png' })] },
  });
  await screen.findByText('上传中…');
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '关闭收集' }));
  await waitFor(() => expect(view.confirmLeave).toHaveBeenCalled());
  expect(view.onClose).not.toHaveBeenCalled();
  await act(async () => finish?.({ id: 'asset' } as never));
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByRole('button', { name: '已保存' });
  expect(view.create.mock.calls[0]?.[0]?.assetIds).toEqual(['asset']);
});
it('restores draft content and refuses to edit an unsupported future draft', async () => {
  const store = new CaptureStore(`composer-${crypto.randomUUID()}`);
  await store.save({ ...newCaptureDraft(), rawText: '恢复我' });
  const view = setup({ store });
  expect(await screen.findByRole('textbox', { name: '收集内容' })).toHaveValue('恢复我');
  view.unmount();
  const futureStore = new CaptureStore(`composer-${crypto.randomUUID()}`);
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
  const store = new CaptureStore(`composer-${crypto.randomUUID()}`);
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
  const store = new CaptureStore(`composer-${crypto.randomUUID()}`);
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
  await screen.findByRole('button', { name: '已保存' });
  expect((await view.store.latest())?.rawText).toBe('另一个标签页的新内容');
});
