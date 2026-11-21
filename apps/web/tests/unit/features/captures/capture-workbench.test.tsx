import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { CaptureWorkbench } from '../../../../src/features/captures/capture-workbench';
import { captureApiMock, captureDetailFixture, captureFixture } from './capture-fixture';

const backendStub = vi.hoisted(() => ({
  GET: vi.fn(async () => ({
    data: { code: 'success', desc: '成功', data: { id: 'user-1', username: 'alice' } },
    response: new Response(),
  })),
  POST: vi.fn(),
}));

vi.mock('../../../../src/app/providers', () => ({
  useBackendClient: () => backendStub,
}));

vi.mock('../../../../src/features/personal-agent/agent-panel', () => ({
  ContextAgentSidebar: ({ capture, onClose }: { capture?: { id: string; title: string }; onClose: () => void }) => (
    <aside aria-label="情境 Agent 模拟" data-agent-capture={capture?.id}>
      <span>{capture?.title}</span>
      <button type="button" onClick={onClose}>
        关闭测试 Agent
      </button>
    </aside>
  ),
}));

vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({ navigate: vi.fn() }),
}));

beforeEach(() => {
  window.localStorage.clear();
});

it('switches between masonry and list views, shows random refresh button, and triggers 5s undo on archive and trash', async () => {
  const card = captureFixture({ id: 'cap-1', kind: 'note', rawText: '瀑布流思考', displayTitle: '瀑布流思考' });
  const detail = captureDetailFixture({ ...card });
  const api = captureApiMock({
    list: vi.fn(async () => ({ items: [card], nextCursor: null })),
    get: vi.fn(async () => detail),
    patch: vi.fn(async (_id, input) => ({
      ...detail,
      archived: input.archived ?? detail.archived,
      pinned: input.pinned ?? detail.pinned,
      revision: 2,
    })),
    trash: vi.fn(async () => ({ ...detail, trashedAt: '2026-09-14T00:00:00Z' })),
    restore: vi.fn(async () => ({ ...detail, trashedAt: null })),
  });
  const onFiltersChange = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const view = render(
    <QueryClientProvider client={client}>
      <CaptureWorkbench api={api} filters={{ view: 'all' }} onFiltersChange={onFiltersChange} />
    </QueryClientProvider>,
  );

  expect(await screen.findByText('瀑布流思考')).toBeVisible();
  expect(document.querySelector('[data-capture-layout="masonry"]')).toBeInTheDocument();

  // Segmented 切换时间流列表视图
  fireEvent.click(screen.getByRole('radio', { name: '时间流' }));
  expect(document.querySelector('[data-capture-layout="list"]')).toBeInTheDocument();
  expect(window.localStorage.getItem('dontskb:capture-layout')).toBe('list');

  // 归档即刻生效并弹出 5 秒 Undo Toast
  fireEvent.click(screen.getByRole('button', { name: '归档' }));
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith('cap-1', { archived: true, baseRevision: 1 }));
  expect(await screen.findByText('已归档')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '撤销归档' }));
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith('cap-1', { archived: false, baseRevision: 2 }));
  const trashBtn = await screen.findByRole('button', { name: '移入回收站' });

  // 移入回收站即刻生效（无确认弹窗）并支持 5 秒撤销
  fireEvent.click(trashBtn);
  await waitFor(() => expect(api.trash).toHaveBeenCalledWith('cap-1'));
  expect(await screen.findByText('已移入回收站')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '撤销移入回收站' }));
  await waitFor(() => expect(api.restore).toHaveBeenCalledWith('cap-1'));
  await screen.findByRole('button', { name: '打开收集：瀑布流思考' });

  // 随便看看视图显示“换一批”按钮并触发重新拉取
  view.rerender(
    <QueryClientProvider client={client}>
      <CaptureWorkbench api={api} filters={{ view: 'random' }} onFiltersChange={onFiltersChange} />
    </QueryClientProvider>,
  );
  const callsBefore = (api.list as ReturnType<typeof vi.fn>).mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: '换一批' }));
  await waitFor(() => expect((api.list as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(callsBefore));

  // 点开卡片打开详情灯箱，并可唤起 ContextAgentSidebar
  fireEvent.click(await screen.findByRole('button', { name: '打开收集：瀑布流思考' }));
  const askAgent = await screen.findByRole('button', { name: '问问 Agent' });
  fireEvent.click(askAgent);
  expect(await screen.findByLabelText('情境 Agent 模拟')).toHaveAttribute('data-agent-capture', 'cap-1');
  fireEvent.click(screen.getByRole('button', { name: '关闭测试 Agent' }));
  expect(screen.queryByLabelText('情境 Agent 模拟')).not.toBeInTheDocument();

  // 关闭灯箱后再操作背景搜索框防抖与清空
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  vi.useFakeTimers();
  const searchBox = screen.getByRole('textbox', { name: '搜索收藏' });
  fireEvent.change(searchBox, { target: { value: '瀑布' } });
  await act(async () => {
    vi.advanceTimersByTime(250);
  });
  vi.useRealTimers();
  expect(onFiltersChange).toHaveBeenCalledWith(expect.objectContaining({ q: '瀑布' }));
});
