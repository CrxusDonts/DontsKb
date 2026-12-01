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
  ContextAgentSidebar: ({
    embedded,
    capture,
    onClose,
    onOpenFullPage,
  }: {
    embedded?: boolean;
    capture?: { id: string; title: string };
    onClose: () => void;
    onOpenFullPage?: (href: string) => void;
  }) => (
    <aside
      aria-label="情境 Agent 模拟"
      data-agent-capture={capture?.id}
      data-agent-embedded={String(Boolean(embedded))}
    >
      <span>{capture?.title}</span>
      {onOpenFullPage && (
        <button type="button" onClick={() => onOpenFullPage(`/agent?captureId=${capture?.id ?? ''}`)}>
          展开完整 Agent 页
        </button>
      )}
      <button type="button" onClick={onClose}>
        关闭测试 Agent
      </button>
    </aside>
  ),
}));

const mockNavigate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({ navigate: mockNavigate }),
}));

beforeEach(() => {
  window.localStorage.clear();
  mockNavigate.mockClear();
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

  // 点开卡片打开详情灯箱，并以 embedded 模式内联唤起 ContextAgentSidebar，支持 ⌘J 切换与展开完整页
  fireEvent.click(await screen.findByRole('button', { name: '打开收集：瀑布流思考' }));
  const askAgent = await screen.findByRole('button', { name: '问问 Agent' });
  fireEvent.click(askAgent);
  const mockAgent = await screen.findByLabelText('情境 Agent 模拟');
  expect(mockAgent).toHaveAttribute('data-agent-capture', 'cap-1');
  expect(mockAgent).toHaveAttribute('data-agent-embedded', 'true');
  fireEvent.keyDown(window, { key: 'j', metaKey: true });
  expect(screen.queryByLabelText('情境 Agent 模拟')).not.toBeInTheDocument();
  fireEvent.keyDown(window, { key: 'j', metaKey: true });
  expect(await screen.findByLabelText('情境 Agent 模拟')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '关闭测试 Agent' }));
  expect(screen.queryByLabelText('情境 Agent 模拟')).not.toBeInTheDocument();

  // 关闭灯箱后再操作背景搜索框防抖与清空
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  vi.useFakeTimers();
  const searchBox = screen.getByRole('textbox', { name: '搜索收藏' });
  fireEvent.compositionStart(searchBox);
  fireEvent.change(searchBox, { target: { value: 'pu' } });
  expect(screen.getByRole('button', { name: '打开收集：瀑布流思考' })).toBeVisible();
  fireEvent.change(searchBox, { target: { value: '瀑布' } });
  fireEvent.compositionEnd(searchBox);
  expect(screen.queryByRole('button', { name: '打开收集：瀑布流思考' })).not.toBeInTheDocument();
  expect(screen.getByRole('status', { name: '正在加载收集内容' })).toBeVisible();
  // 防抖期间外部 filters 切换为 pinned，防抖触发时应保留最新的 view: 'pinned'
  view.rerender(
    <QueryClientProvider client={client}>
      <CaptureWorkbench api={api} filters={{ view: 'pinned' }} onFiltersChange={onFiltersChange} />
    </QueryClientProvider>,
  );
  await act(async () => {
    vi.advanceTimersByTime(250);
  });
  vi.useRealTimers();
  expect(onFiltersChange).toHaveBeenCalledWith({ view: 'pinned', q: '瀑布' });
});

it('syncs /captures/$captureId URL on J/K navigation, permanent delete, and Agent full-page expansion', async () => {
  const c1 = captureFixture({ id: 'cap-1', displayTitle: '第一张', trashedAt: '2026-09-14T00:00:00Z' });
  const c2 = captureFixture({ id: 'cap-2', displayTitle: '第二张', trashedAt: '2026-09-14T00:00:00Z' });
  const api = captureApiMock({
    list: vi.fn(async () => ({ items: [c1, c2], nextCursor: null })),
    get: vi.fn(async id => captureDetailFixture({ ...(id === 'cap-1' ? c1 : c2), trashedAt: null })),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={client}>
      <CaptureWorkbench api={api} filters={{ view: 'all' }} initialId="cap-1" onFiltersChange={vi.fn()} />
    </QueryClientProvider>,
  );

  await screen.findByText('这是提取后的站内纯净正文内容。');

  fireEvent.keyDown(window, { key: 'j' });
  expect(mockNavigate).toHaveBeenCalledWith(
    expect.objectContaining({ to: '/captures/$captureId', params: { captureId: 'cap-2' }, replace: true }),
  );

  fireEvent.click(await screen.findByRole('button', { name: '问问 Agent' }));
  fireEvent.click(await screen.findByRole('button', { name: '展开完整 Agent 页' }));
  expect(mockNavigate).toHaveBeenCalledWith({ href: '/agent?captureId=cap-2' });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('opens 440px split reading pane on wide viewports, separates AI summary from snapshot markdown, and falls back to dialog on narrow viewports', async () => {
  const card = captureFixture({ id: 'cap-split', kind: 'link', displayTitle: '暖纸感工具哲学' });
  const detail = captureDetailFixture({ ...card });
  const api = captureApiMock({
    list: vi.fn(async () => ({ items: [card], nextCursor: null })),
    get: vi.fn(async () => detail),
    promoteToDocument: vi.fn(async () => ({ documentId: 'doc-split', title: '暖纸感工具哲学' })),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const view = render(
    <QueryClientProvider client={client}>
      <CaptureWorkbench api={api} filters={{ view: 'all' }} onFiltersChange={vi.fn()} />
    </QueryClientProvider>,
  );

  const workbench = document.querySelector('[data-capture-workbench]')!;
  expect(workbench).toHaveAttribute('data-split-open', 'false');

  // 点击卡片在右侧打开 440px 精读整理分栏（非弹窗），清晰区分 AI 摘要与原始快照正文
  fireEvent.click(await screen.findByRole('button', { name: '打开收集：暖纸感工具哲学' }));
  const splitPane = await screen.findByLabelText('收集卡片阅读与整理');
  expect(splitPane).toHaveAttribute('data-capture-split-pane');
  expect(workbench).toHaveAttribute('data-split-open', 'true');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  expect(await screen.findByLabelText('AI 摘要')).toHaveTextContent('AI 提取的核心摘要');
  expect(screen.getByText('这是提取后的站内纯净正文内容。')).toBeVisible();
  expect(screen.getByRole('button', { name: '复制 Markdown' })).toBeVisible();
  expect(screen.getByRole('button', { name: '转为正式页面' })).toBeVisible();

  // 可从分栏弹窗展开阅读
  fireEvent.click(screen.getByRole('button', { name: '弹窗展开阅读' }));
  expect(await screen.findByRole('dialog')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(workbench).toHaveAttribute('data-split-open', 'false');
  view.unmount();

  // 紧凑模式（侧栏扩展/窄视图）直接打开灯箱弹窗
  const compactClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={compactClient}>
      <CaptureWorkbench api={api} compactFilters filters={{ view: 'all' }} onFiltersChange={vi.fn()} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: '打开收集：暖纸感工具哲学' }));
  expect(await screen.findByRole('dialog')).toBeVisible();
});
