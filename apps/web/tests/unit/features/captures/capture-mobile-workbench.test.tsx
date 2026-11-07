import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CaptureWorkbench } from '../../../../src/features/captures/capture-workbench';
import { confirmAction } from '../../../../src/ui/confirm-action';
import { captureFixture } from './capture-fixture';

const runtime = vi.hoisted(() => ({ kind: 'mobile' }));
const auth = vi.hoisted(() => ({ generation: 0 }));
const api = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn() }));
const backend = vi.hoisted(() => ({ GET: vi.fn() }));
vi.mock('../../../../src/app/capabilities', () => ({
  backendCapabilities: { agent: true },
  legacyAgentEnabled: true,
  personalAgentEnabled: () => false,
}));
vi.mock('../../../../src/platform/runtime', () => ({
  getPlatform: () => ({ kind: runtime.kind, apiOrigin: 'https://test.example' }),
}));
vi.mock('../../../../src/app/providers', () => ({ useApiClient: () => api, useBackendClient: () => backend }));
vi.mock('../../../../src/features/auth/auth-client', async () => {
  const stub = (await import('../../../support/auth-client-stub')).authClientStub();
  return {
    ...stub,
    authSession: {
      ...stub.authSession,
      createSessionGuard: () => {
        const generation = auth.generation;
        return () => generation === auth.generation;
      },
    },
  };
});
vi.mock('../../../../src/features/captures/capture-composer', () => ({
  CaptureComposer: ({ open, onClose }: { open: boolean; onClose: () => void }) => {
    const [text, setText] = useState('');
    return open ? (
      <div role="dialog" aria-label="快捷收集测试">
        <input aria-label="收集测试草稿" value={text} onChange={event => setText(event.target.value)} />
        <button type="button" onClick={onClose}>
          关闭测试收集
        </button>
      </div>
    ) : null;
  },
}));
vi.mock('../../../../src/features/auth/logout-button', () => ({ useLogoutDeparture: () => () => () => {} }));
vi.mock('@tanstack/react-router', () => ({
  useRouter: () => undefined,
  Link: ({ children }: { children: React.ReactNode }) => <a href="/captures/test">{children}</a>,
}));
vi.mock('../../../../src/ui/confirm-action', () => ({ confirmAction: vi.fn().mockResolvedValue(false) }));

function setup(detail = false, capture = captureFixture(), inlineNavigation = false) {
  api.GET.mockResolvedValue({ data: capture, response: new Response() });
  backend.GET.mockResolvedValue({
    data: { code: 'success', desc: '成功', data: { ...capture, linkedDocuments: [] } },
    response: new Response(),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CaptureWorkbench
        inlineNavigation={inlineNavigation}
        filters={{}}
        onFiltersChange={vi.fn()}
        initialId={detail ? capture.id : undefined}
        api={{ list: async () => ({ items: [capture], nextCursor: null }) }}
      />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  runtime.kind = 'mobile';
  api.GET.mockReset();
  api.POST.mockReset();
  vi.mocked(confirmAction).mockReset().mockResolvedValue(false);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('opens quick collection through the shared event without mutating or reordering loaded cards', async () => {
  setup();
  await screen.findByRole('heading', { name: '收集箱' });
  await screen.findByRole('link', { name: '打开卡片：站点标题' });
  const order = Array.from(document.querySelectorAll('[data-capture-id]')).map(card =>
    card.getAttribute('data-capture-id'),
  );
  const event = vi.fn();
  window.addEventListener('dontskb:capture-compose', event);
  try {
    fireEvent.click(screen.getByRole('button', { name: '新建收集' }));
    await screen.findByRole('dialog', { name: '快捷收集测试' });
    expect(event).toHaveBeenCalledOnce();
    expect(
      Array.from(document.querySelectorAll('[data-capture-id]')).map(card => card.getAttribute('data-capture-id')),
    ).toEqual(order);
    expect(api.POST).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('dontskb:capture-compose', event);
  }
});

it('attaches exact original input and source to an unsent Agent context, excluding generated summaries and document identities', async () => {
  const capture = captureFixture({
    rawText: '第一段原文\n第二段原文',
    previewDescription: '摘要不能替代原文',
    note: '已保存备注',
  });
  setup(true, capture);
  const contexts: Record<string, unknown>[] = [];
  const listener = (event: Event) => contexts.push((event as CustomEvent).detail);
  window.addEventListener('dontskb:agent-context', listener);
  try {
    fireEvent.click(await screen.findByRole('button', { name: '交给 Agent' }));
    await waitFor(() => expect(contexts).toHaveLength(1));
    expect(contexts[0]).toMatchObject({
      kind: 'selection',
      title: capture.displayTitle,
      text: expect.stringContaining(capture.rawText),
    });
    expect(contexts[0]?.text).toContain(capture.sourceUrl);
    expect(contexts[0]?.text).toContain(capture.id);
    expect(contexts[0]?.text).not.toContain(capture.previewDescription);
    expect(contexts[0]).not.toHaveProperty('documentId');
    expect(contexts[0]).not.toHaveProperty('baseRevision');
    expect(api.POST).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('dontskb:agent-context', listener);
  }
});

it('keeps unsaved capture notes when the user cancels leaving for Agent', async () => {
  setup(true);
  const listener = vi.fn();
  window.addEventListener('dontskb:agent-context', listener);
  try {
    fireEvent.change(await screen.findByLabelText('我的备注'), { target: { value: '尚未保存的想法' } });
    fireEvent.click(screen.getByRole('button', { name: '交给 Agent' }));
    await waitFor(() => expect(confirmAction).toHaveBeenCalled());
    expect(listener).not.toHaveBeenCalled();
    expect(screen.getByLabelText('我的备注')).toHaveValue('尚未保存的想法');
  } finally {
    window.removeEventListener('dontskb:agent-context', listener);
  }
});

it('retains desktop heading and collection controls without adding mobile handoff', async () => {
  runtime.kind = 'web';
  const view = setup(true);
  await screen.findByRole('heading', { name: '收集整理工作台' });
  expect(screen.getByRole('button', { name: '新建收集' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '交给 Agent' })).not.toBeInTheDocument();
  expect(view.container.querySelector('.capture-mobile-collect')).not.toBeInTheDocument();
});

it('does not hand old account materials to Agent after an account change during departure confirmation', async () => {
  setup(true);
  let resolve!: (value: boolean) => void;
  vi.mocked(confirmAction).mockImplementationOnce(
    () =>
      new Promise<boolean>(done => {
        resolve = done;
      }),
  );
  const listener = vi.fn();
  window.addEventListener('dontskb:agent-context', listener);
  try {
    fireEvent.change(await screen.findByLabelText('我的备注'), { target: { value: '尚未保存' } });
    fireEvent.click(screen.getByRole('button', { name: '交给 Agent' }));
    await waitFor(() => expect(resolve).toBeDefined());
    auth.generation++;
    await act(async () => resolve(true));
    expect(listener).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('dontskb:agent-context', listener);
  }
});

it('preserves mounted list nodes and order while opening and closing a detail', async () => {
  setup();
  const link = await screen.findByRole('link', { name: '打开卡片：站点标题' });
  const list = document.querySelector('.capture-inbox');
  const card = document.querySelector('[data-capture-id]');
  fireEvent.click(link);
  await screen.findByRole('button', { name: '交给 Agent' });
  expect(document.querySelector('.capture-inbox')).toBe(list);
  expect(document.querySelector('[data-capture-id]')).toBe(card);
  fireEvent.click(screen.getByRole('button', { name: '返回收集箱' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: '交给 Agent' })).not.toBeInTheDocument());
  expect(document.querySelector('.capture-inbox')).toBe(list);
  expect(document.querySelector('[data-capture-id]')).toBe(card);
});

it('rejects oversized source material explicitly without silently clipping it or sending a task', async () => {
  setup(true, captureFixture({ rawText: 'x'.repeat(100_000) }));
  const listener = vi.fn();
  window.addEventListener('dontskb:agent-context', listener);
  try {
    fireEvent.click(await screen.findByRole('button', { name: '交给 Agent' }));
    await screen.findByText('原始内容超过 Agent 单份材料长度上限，请先选择需要处理的部分。');
    expect(listener).not.toHaveBeenCalled();
    expect(api.POST).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('dontskb:agent-context', listener);
  }
});

it.each([false, true])('keeps quick collection reachable outside hidden list streams with detail=%s', async detail => {
  const style = document.createElement('style');
  style.textContent = '.capture-workbench[data-detail-open="true"] > .capture-workbench-stream { display: none; }';
  document.head.appendChild(style);
  try {
    const subscriptions = vi.spyOn(window, 'addEventListener');
    const view = setup(detail);
    await screen.findByRole('heading', { name: detail ? '站点标题' : '收集箱', level: detail ? 1 : 2 });
    expect(subscriptions.mock.calls.filter(call => call[0] === 'dontskb:capture-compose')).toHaveLength(1);
    const button = screen.getByRole('button', { name: '新建收集' });
    expect(button).toBeVisible();
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog', { name: '快捷收集测试' });
    expect(dialog).toBeVisible();
    fireEvent.change(screen.getByLabelText('收集测试草稿'), { target: { value: '未发送的收集草稿' } });
    fireEvent.click(screen.getByRole('button', { name: '关闭测试收集' }));
    expect(screen.queryByRole('dialog', { name: '快捷收集测试' })).not.toBeInTheDocument();
    // Workspace Agent navigation hides and later shows this same mounted workspace.
    view.container.style.visibility = 'hidden';
    view.container.style.visibility = 'visible';
    const returned = screen.getByRole('button', { name: '新建收集' });
    expect(returned).toBe(button);
    fireEvent.click(returned);
    await screen.findByRole('dialog', { name: '快捷收集测试' });
    expect(screen.getByLabelText('收集测试草稿')).toHaveValue('未发送的收集草稿');
    expect(screen.getAllByRole('button', { name: '新建收集' })).toHaveLength(1);
  } finally {
    style.remove();
  }
});

it('keeps unsupported Agent handoff out of the compact plugin inspector', async () => {
  setup(true, captureFixture(), true);
  await screen.findByRole('button', { name: '返回收集箱' });
  await screen.findByRole('heading', { level: 1, name: '站点标题' });
  expect(screen.queryByRole('button', { name: '交给 Agent' })).not.toBeInTheDocument();
});
