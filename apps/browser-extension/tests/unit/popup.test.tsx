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
  author: 'Alice',
  coverImageUrl: 'https://example.com/cover.png',
  readableMarkdown: '# 可收藏的文章\n\n正文段落',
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
it('shows current page with snapshot status, focuses entry, sends v2 entry/tags/clientSnapshot', async () => {
  const x = setup();
  render(<App />);
  await screen.findByText('可收藏的文章');
  expect(screen.getByText('已提取网页正文快照')).toBeVisible();
  const entry = screen.getByLabelText('追记（可选）');
  const tags = screen.getByLabelText('标签（可选）');
  // The title is committed before the passive effect moves focus.
  await waitFor(() => expect(entry).toHaveFocus(), { timeout: 5_000 });
  fireEvent.change(entry, { target: { value: '以后阅读' } });
  fireEvent.change(tags, { target: { value: '阅读, AI' } });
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
  expect(entry).toHaveAttribute('data-slot', 'textarea');
  const sent = x.sendMessage.mock.calls.find(
    ([message]) => message.type === 'CAPTURE_CURRENT_PAGE',
  )?.[0] as unknown as {
    input: Record<string, unknown>;
    expected: unknown;
  };
  expect(sent).toMatchObject({
    expected: { server: status.server, identity: status.identity },
    input: {
      rawText: '',
      sourceUrl: page.url,
      entry: '以后阅读',
      tags: ['阅读', 'AI'],
      clientSnapshot: {
        title: page.title,
        description: page.description,
        siteName: page.siteName,
        author: page.author,
        coverImageUrl: page.coverImageUrl,
        readableMarkdown: page.readableMarkdown,
      },
    },
  });
  expect(sent.input).not.toHaveProperty('source');
  expect(sent.input).not.toHaveProperty('note');
  expect(sent.input).not.toHaveProperty('userTitle');
  await act(async () =>
    finish({
      ok: true,
      data: {
        id: 'job',
        state: 'succeeded',
        server: status.server,
        input: {},
        receipt: { id: 'c', revision: 1 },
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

it('strips # from tags, keeps inputs unlocked on invalid/excess tags, and maps QUEUE_FULL accurately', async () => {
  const x = setup();
  render(<App />);
  await screen.findByText('可收藏的文章');
  const entry = screen.getByLabelText('追记（可选）');
  const tags = screen.getByLabelText('标签（可选）');

  // Invalid tag (>50 chars) must fail before locking frozen.current so user can edit and retry.
  fireEvent.change(entry, { target: { value: '保留追记' } });
  fireEvent.change(tags, { target: { value: `#${'x'.repeat(51)}` } });
  fireEvent.click(screen.getByRole('button', { name: '收藏' }));
  await screen.findByText('标签格式无效：每个标签最多 50 个字符，且不能包含空白或控制字符。');
  expect(tags).not.toBeDisabled();
  expect(entry).not.toBeDisabled();
  expect(x.sendMessage.mock.calls.some(([m]) => m.type === 'CAPTURE_CURRENT_PAGE')).toBe(false);

  // Too many tags (>20) must be reported instead of silently truncated.
  fireEvent.change(tags, { target: { value: Array.from({ length: 21 }, (_, i) => `#tag${i}`).join(' ') } });
  fireEvent.click(screen.getByRole('button', { name: '收藏' }));
  await screen.findByText('标签数量过多：单条收集最多支持 20 个标签。');
  expect(tags).not.toBeDisabled();
  expect(x.sendMessage.mock.calls.some(([m]) => m.type === 'CAPTURE_CURRENT_PAGE')).toBe(false);

  // Valid #tags normalize cleanly and QUEUE_FULL gets a clear queue message rather than uncertain-outcome text.
  x.sendMessage.mockImplementation(message =>
    Promise.resolve(
      message.type === 'CAPTURE_CURRENT_PAGE'
        ? { ok: false, errorCode: 'QUEUE_FULL', data: null }
        : { ok: true, data: message.type === 'GET_STATUS' ? status : [] },
    ),
  );
  fireEvent.change(tags, { target: { value: '#阅读, ##AI, 阅读' } });
  fireEvent.click(screen.getByRole('button', { name: '收藏' }));
  await screen.findByText('本地待保存队列已满，请先等待或重试已有待保存内容。');
  const sent = x.sendMessage.mock.calls.find(([m]) => m.type === 'CAPTURE_CURRENT_PAGE')?.[0] as unknown as {
    input: { tags: string[] };
  };
  expect(sent.input.tags).toEqual(['阅读', 'AI']);
});

it('supports #tag chips add/remove/backspace, Cmd+Enter submit, and header secondary actions', async () => {
  const createTab = vi.fn();
  const x = setup();
  vi.stubGlobal('chrome', {
    runtime: { sendMessage: x.sendMessage },
    permissions: x.permissions,
    tabs: { query: vi.fn(async () => [{ id: 7 }]), create: createTab },
    scripting: { executeScript: vi.fn(async () => [{ result: page }]) },
  });
  render(<App />);
  await screen.findByText('可收藏的文章');

  const tags = screen.getByLabelText('标签（可选）');
  fireEvent.change(tags, { target: { value: '#产品思考' } });
  fireEvent.keyDown(tags, { key: 'Enter' });
  expect(screen.getByText('#产品思考')).toBeVisible();
  expect(tags).toHaveValue('');

  fireEvent.change(tags, { target: { value: '界面设计, 设计系统' } });
  fireEvent.keyDown(tags, { key: 'Enter' });
  expect(screen.getByText('#界面设计')).toBeVisible();
  expect(screen.getByText('#设计系统')).toBeVisible();

  // Backspace on empty input pops the last chip.
  fireEvent.keyDown(tags, { key: 'Backspace' });
  expect(screen.queryByText('#设计系统')).toBeNull();

  // Explicit remove button removes the specific chip.
  fireEvent.click(screen.getByRole('button', { name: '移除标签 界面设计' }));
  expect(screen.queryByText('#界面设计')).toBeNull();

  // Header icon-first buttons open the inbox and toggle connection settings.
  fireEvent.click(screen.getByRole('button', { name: '打开网页版收集箱' }));
  expect(createTab).toHaveBeenCalledWith({ url: 'https://kb.example/captures' });

  const settingsToggle = screen.getByRole('button', { name: '连接设置' });
  expect(settingsToggle).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(settingsToggle);
  expect(settingsToggle).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('button', { name: '退出连接' })).toBeVisible();

  // Cmd+Enter inside entry submits remaining draft tags merged with committed chips.
  fireEvent.change(tags, { target: { value: '写作' } });
  const entry = screen.getByLabelText('追记（可选）');
  fireEvent.change(entry, { target: { value: '快捷键提交' } });
  fireEvent.keyDown(entry, { key: 'Enter', metaKey: true });

  await waitFor(() => expect(x.sendMessage.mock.calls.some(([m]) => m.type === 'CAPTURE_CURRENT_PAGE')).toBe(true));
  const sent = x.sendMessage.mock.calls.find(([m]) => m.type === 'CAPTURE_CURRENT_PAGE')?.[0] as unknown as {
    input: { entry: string; tags: string[] };
  };
  expect(sent.input.entry).toBe('快捷键提交');
  expect(sent.input.tags).toEqual(['产品思考', '写作']);
});
