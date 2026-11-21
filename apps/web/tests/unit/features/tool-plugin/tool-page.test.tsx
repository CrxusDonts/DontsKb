import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { ToolPage } from '../../../../src/features/tool-plugin/tool-page';
import { captureApiMock, captureDetailFixture, captureFixture } from '../captures/capture-fixture';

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

vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({
    history: {
      block: () => () => {},
    },
    navigate: vi.fn(),
  }),
}));

vi.mock('../../../../src/features/personal-agent/agent-panel', () => ({
  ContextAgentSidebar: () => null,
}));

beforeEach(() => {
  backendStub.GET.mockClear();
});

it('uses CaptureWorkbench composer host without mounting a duplicate CaptureComposer in inbox mode and opens promoted documents inside tool mode', async () => {
  const card = captureFixture({ id: 'tool-cap-1', displayTitle: '工具收集卡' });
  const detail = captureDetailFixture({ ...card });
  const captureApi = captureApiMock({
    list: vi.fn(async () => ({ items: [card], nextCursor: null })),
    get: vi.fn(async () => detail),
    promoteToDocument: vi.fn(async () => ({ documentId: 'doc-from-tool', title: '工具收集卡' })),
  });
  const onNavigate = vi.fn(async () => {});
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const composeListener = vi.fn();
  window.addEventListener('dontskb:capture-compose', composeListener);

  try {
    render(
      <QueryClientProvider client={client}>
        <ToolPage
          search={{ mode: 'inbox' }}
          onNavigate={onNavigate}
          session={{ hasSession: async () => true }}
          captureApi={captureApi}
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('工具收集卡')).toBeVisible();
    await waitFor(() => expect(screen.getByRole('textbox', { name: '快速收集' })).toBeEnabled());

    // 点击顶栏“快速收集”应通过事件复用 CaptureWorkbench 的 CaptureComposerHost，不产生重复 Composer 实例
    fireEvent.click(screen.getByRole('button', { name: '快速收集' }));
    expect(composeListener).toHaveBeenCalledOnce();
    expect(await screen.findAllByRole('dialog', { name: '收集' })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: '关闭收集' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '收集' })).not.toBeInTheDocument());

    // 在工具箱内一步转正文章应留在 /tool 的 editor 模式
    fireEvent.click(screen.getByRole('button', { name: '打开收集：工具收集卡' }));
    await screen.findByText('这是提取后的站内纯净正文内容。');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '更多操作' }));
    await user.click(await screen.findByRole('menuitem', { name: '一键转为知识库文章' }));
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith({ mode: 'editor', documentId: 'doc-from-tool' }));
  } finally {
    window.removeEventListener('dontskb:capture-compose', composeListener);
  }
});
