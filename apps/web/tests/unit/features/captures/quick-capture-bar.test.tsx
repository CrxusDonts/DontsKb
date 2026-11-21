import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CaptureCreateResult, CaptureWriterApi } from '../../../../src/features/captures/capture-api';
import { CaptureStore, newCaptureDraft } from '../../../../src/features/captures/composing/capture-store';
import { QuickCaptureBar } from '../../../../src/features/captures/composing/quick-capture-bar';
import { captureDetailFixture } from './capture-fixture';

const stores: CaptureStore[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
});
function setup() {
  const store = new CaptureStore(`quick-${crypto.randomUUID()}`, { userId: 'quick-test' });
  stores.push(store);
  const detail = captureDetailFixture();
  const api = {
    create: vi.fn<CaptureWriterApi['create']>(async () => ({
      id: detail.id,
      revision: 1,
      capture: detail,
    })),
    get: vi.fn<CaptureWriterApi['get']>(async () => detail),
  };
  const onExpand = vi.fn();
  const view = render(<QuickCaptureBar store={store} api={api} onExpand={onExpand} />);
  return { ...view, store, api, onExpand, detail };
}
it('submits on Enter, clears acknowledged content and announces success', async () => {
  const view = setup();
  const input = await screen.findByRole('textbox', { name: '快速收集' });
  await waitFor(() => expect(input).not.toBeDisabled());
  fireEvent.change(input, { target: { value: '快速想法' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await screen.findByText('已收集');
  expect(input).toHaveValue('');
  expect(view.api.create).toHaveBeenCalledOnce();
});
it('provides a clickable collect action with pending feedback and keeps content until the receipt', async () => {
  const view = setup();
  let acknowledge!: (receipt: CaptureCreateResult) => void;
  view.api.create.mockImplementationOnce(() => new Promise(resolve => (acknowledge = resolve)));
  const input = screen.getByRole('textbox', { name: '快速收集' });
  await waitFor(() => expect(input).not.toBeDisabled());
  const collect = screen.getByRole('button', { name: /^收集$/ });
  expect(collect).toBeDisabled();
  fireEvent.change(input, { target: { value: '通过按钮收集这条想法' } });
  expect(collect).toBeEnabled();
  fireEvent.click(collect);
  await waitFor(() => expect(view.api.create).toHaveBeenCalledOnce());
  expect(screen.getByRole('button', { name: '收集中…' })).toHaveAttribute('aria-busy', 'true');
  expect(input).toHaveValue('通过按钮收集这条想法');
  expect(input).toBeDisabled();
  await act(async () => acknowledge({ id: 'capture-1', revision: 1, capture: view.detail }));
  await screen.findByText('已收集');
  expect(input).toHaveValue('');
  expect(input).toHaveFocus();
});
it('leaves Shift+Enter and both composition Enter signals to the input method', async () => {
  const view = setup();
  const input = await screen.findByRole('textbox', { name: '快速收集' });
  await waitFor(() => expect(input).not.toBeDisabled());
  fireEvent.change(input, { target: { value: '输入中' } });
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
  expect(view.api.create).not.toHaveBeenCalled();
});
it('retries an unknown result with exactly the same request', async () => {
  const view = setup();
  const input = await screen.findByRole('textbox', { name: '快速收集' });
  await waitFor(() => expect(input).not.toBeDisabled());
  view.api.create.mockRejectedValueOnce(new Error('offline'));
  fireEvent.change(input, { target: { value: '别丢掉' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  const retry = await screen.findByRole('button', { name: '重试' });
  expect(screen.queryByRole('button', { name: /^收集$/ })).not.toBeInTheDocument();
  fireEvent.click(retry);
  await screen.findByText('已收集');
  expect(view.api.create.mock.calls[1]?.[0]).toEqual(view.api.create.mock.calls[0]?.[0]);
});
it('checkpoints text before expanding and reloads the draft left by the composer', async () => {
  const view = setup();
  const input = await screen.findByRole('textbox', { name: '快速收集' });
  await waitFor(() => expect(input).not.toBeDisabled());
  fireEvent.change(input, { target: { value: '带入完整收集' } });
  fireEvent.click(screen.getByRole('button', { name: '添加图片或文件' }));
  await waitFor(() => expect(view.onExpand).toHaveBeenCalledOnce());
  const draft = (await view.store.latest())!;
  expect(draft.rawText).toBe('带入完整收集');
  view.rerender(<QuickCaptureBar store={view.store} api={view.api} onExpand={view.onExpand} suspended />);
  await act(async () => {
    await view.store.save({ ...draft, rawText: '对话框留下的文字' });
  });
  view.rerender(<QuickCaptureBar store={view.store} api={view.api} onExpand={view.onExpand} />);
  await waitFor(() => expect(input).toHaveValue('对话框留下的文字'));
});
it('blocks overlong content and preserves it locally', async () => {
  const view = setup();
  const input = await screen.findByRole('textbox', { name: '快速收集' });
  await waitFor(() => expect(input).not.toBeDisabled());
  fireEvent.change(input, { target: { value: '字'.repeat(20001) } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await screen.findByText(/最多 20000 字/);
  expect(view.api.create).not.toHaveBeenCalled();
  await waitFor(async () => expect((await view.store.latest())?.rawText).toHaveLength(20001));
});
it('restores a frozen draft as locked with a retry action', async () => {
  const view = setup();
  view.unmount();
  const draft = { ...newCaptureDraft(view.store.owner), rawText: '恢复冻结输入' };
  await view.store.save({
    ...draft,
    submission: { clientOperationId: draft.clientOperationId, rawText: draft.rawText },
  });
  render(<QuickCaptureBar store={view.store} api={view.api} onExpand={view.onExpand} />);
  await screen.findByRole('button', { name: '重试' });
  expect(screen.getByRole('textbox', { name: '快速收集' })).toBeDisabled();
});

it('checkpoints immediately on logout, clears the form and ignores a late creation receipt', async () => {
  const { authSession } = await import('../../../../src/features/auth/auth-client');
  let current = true;
  const listeners = new Set<(event: 'signed-in' | 'signed-out') => void>();
  const session = {
    ...authSession,
    createSessionGuard: () => () => current,
    subscribe: (listener: (event: 'signed-in' | 'signed-out') => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const store = new CaptureStore(`quick-logout-${crypto.randomUUID()}`, { userId: 'quick-logout' });
  stores.push(store);
  let finish!: (value: CaptureCreateResult) => void;
  const api = {
    create: vi.fn<CaptureWriterApi['create']>(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    ),
    get: vi.fn<CaptureWriterApi['get']>(async () => captureDetailFixture()),
  };
  render(<QuickCaptureBar store={store} session={session} api={api} onExpand={vi.fn()} />);
  const input = screen.getByRole('textbox', { name: '快速收集' });
  await waitFor(() => expect(input).not.toBeDisabled());
  fireEvent.change(input, { target: { value: '原账号的冻结草稿' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(api.create).toHaveBeenCalledOnce());
  await act(async () => {
    current = false;
    for (const listener of listeners) listener('signed-out');
    finish({ id: 'late', revision: 1, capture: captureDetailFixture({ id: 'late' }) });
  });
  expect(input).toHaveValue('');
  expect((await store.latest())?.rawText).toBe('原账号的冻结草稿');
  expect(api.get).not.toHaveBeenCalled();
});

it('keeps serial typing checkpoints in one draft and one operation', async () => {
  const view = setup();
  const input = screen.getByRole('textbox', { name: '快速收集' });
  await waitFor(() => expect(input).not.toBeDisabled());
  fireEvent.change(input, { target: { value: '第一段' } });
  await waitFor(async () => expect((await view.store.latest())?.rawText).toBe('第一段'));
  const first = (await view.store.latest())!;
  fireEvent.change(input, { target: { value: '第一段，第二段' } });
  await waitFor(async () => expect((await view.store.latest())?.rawText).toBe('第一段，第二段'));
  expect((await view.store.latest())?.id).toBe(first.id);
  expect((await view.store.latest())?.clientOperationId).toBe(first.clientOperationId);
});
