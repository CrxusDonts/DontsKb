// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../../src/popup/app';

const page = {
  url: 'https://example.com/a',
  title: '可收藏的文章',
  description: '简介',
  siteName: 'Example',
  selection: null,
};
const status = {
  state: 'active',
  server: 'https://kb.example',
  identity: { id: 'u', username: 'w' },
  login: null,
};
function setup(state: typeof status | Record<string, unknown> = status) {
  const sendMessage = vi.fn(async (message: { type: string }) => ({
    ok: true,
    data: message.type === 'GET_STATUS' ? state : message.type === 'LIST_JOBS' ? [] : null,
  }));
  const permissions = { request: vi.fn(async () => true) };
  vi.stubGlobal('chrome', {
    runtime: { sendMessage },
    permissions,
    tabs: { query: vi.fn(async () => [{ id: 7 }]), create: vi.fn() },
    scripting: { executeScript: vi.fn(async () => [{ result: page }]) },
  });
  return { sendMessage, permissions };
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('shows current page, focuses note and gives immediate stable saving feedback before durable reply', async () => {
  const x = setup();
  render(<App />);
  await screen.findByText('可收藏的文章');
  const note = screen.getByLabelText('备注（可选）');
  // The title is committed before the passive effect moves focus.
  await waitFor(() => expect(note).toHaveFocus(), { timeout: 5_000 });
  fireEvent.change(note, { target: { value: '以后阅读' } });
  let finish!: (value: unknown) => void;
  x.sendMessage.mockImplementation(message =>
    message.type === 'CAPTURE_CURRENT_PAGE'
      ? new Promise(resolve => {
          finish = resolve as typeof finish;
        })
      : Promise.resolve({ ok: true, data: message.type === 'GET_STATUS' ? status : [] }),
  );
  fireEvent.click(screen.getByRole('button', { name: '收藏' }));
  expect(screen.getByRole('button', { name: '正在保存…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '正在保存…' })).toHaveAttribute('data-slot', 'button');
  expect(note).toHaveAttribute('data-slot', 'textarea');
  const sent = x.sendMessage.mock.calls.find(([message]) => message.type === 'CAPTURE_CURRENT_PAGE')?.[0];
  expect(sent).toMatchObject({
    expected: { server: status.server, identity: status.identity },
    input: { rawText: '', sourceUrl: page.url, note: '以后阅读' },
  });
  await act(async () =>
    finish({
      ok: true,
      data: {
        id: 'job',
        state: 'succeeded',
        server: status.server,
        input: {},
        receipt: { id: 'c', previewStatus: 'pending', webPath: '/captures/c' },
      },
    }),
  );
  expect(await screen.findByRole('button', { name: '打开卡片' })).toBeVisible();
  expect(screen.getByRole('button', { name: '已收藏' })).toBeVisible();
  await waitFor(() => expect(screen.getByRole('button', { name: '打开卡片' })).toHaveFocus(), { timeout: 5_000 });
});
it('clearly requests just the original origin after permission revocation, preserving session', async () => {
  const x = setup({ ...status, state: 'permission_missing' });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: '重新允许访问' }));
  await waitFor(() => expect(x.permissions.request).toHaveBeenCalledWith({ origins: ['https://kb.example/*'] }));
  expect(x.sendMessage.mock.calls.some(([m]) => m.type === 'START_LOGIN')).toBe(false);
});
it('explains a stale connection rejection and retains the same frozen target and operation on retry', async () => {
  const x = setup();
  render(<App />);
  await screen.findByText('可收藏的文章');
  x.sendMessage.mockImplementation(message =>
    Promise.resolve(
      message.type === 'CAPTURE_CURRENT_PAGE'
        ? { ok: false, errorCode: 'CAPTURE_BINDING_MISMATCH', data: null }
        : { ok: true, data: message.type === 'GET_STATUS' ? status : [] },
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: '收藏' }));
  await screen.findByText('连接已更改，请切回原服务器和账号后重试。');
  fireEvent.click(screen.getByRole('button', { name: '重试收藏' }));
  const calls = x.sendMessage.mock.calls.filter(([message]) => message.type === 'CAPTURE_CURRENT_PAGE');
  expect(calls).toHaveLength(2);
  expect(calls[1]?.[0]).toEqual(calls[0]?.[0]);
});
