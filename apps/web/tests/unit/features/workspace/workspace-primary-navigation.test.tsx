import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { WorkspaceShell } from '../../../../src/features/workspace/workspace-shell';
import { matchMediaStub } from '../../../support/match-media';

const navigate = vi.hoisted(() => vi.fn(async () => undefined));
const preloadRoute = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useRouter: () => ({ navigate, preloadRoute }),
}));
beforeEach(() => {
  navigate.mockClear();
  preloadRoute.mockClear();
  window.localStorage.clear();
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: matchMediaStub(() => true) });
});
it('switches the single right slot from details to Agent with the new shortcuts', () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WorkspaceShell editor={<div />} />
    </QueryClientProvider>,
  );
  fireEvent.keyDown(window, { key: 'i', metaKey: true, shiftKey: true });
  expect(screen.getByRole('complementary', { name: '页面详情' })).toBeVisible();
  fireEvent.keyDown(window, { key: 'j', metaKey: true });
  expect(screen.queryByRole('complementary', { name: '页面详情' })).not.toBeInTheDocument();
  expect(screen.getByRole('complementary', { name: 'Agent' })).toBeVisible();
});
it('blocks inbox navigation when the departure checkpoint rejects it', async () => {
  const guard = vi.fn(async () => false);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WorkspaceShell editor={<div />} beforeWorkspaceNavigation={guard} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('link', { name: '收集箱' }));
  await waitFor(() => expect(guard).toHaveBeenCalledOnce());
  expect(navigate).not.toHaveBeenCalled();
});
it.each([false, true])('preserves the document departure checkpoint before Agent navigation: %s', async accepted => {
  const guard = vi.fn(async () => accepted);
  render(
    <WorkspaceShell
      editor={<div data-testid="editor" />}
      currentDocumentId="doc-1"
      beforeWorkspaceNavigation={guard}
    />,
  );
  const original = screen.getByTestId('editor');
  fireEvent.click(screen.getByRole('link', { name: 'Agent' }));
  await waitFor(() => expect(guard).toHaveBeenCalledOnce());
  if (accepted) await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/agent', search: {} }));
  else expect(navigate).not.toHaveBeenCalled();
  expect(screen.getByTestId('editor')).toBe(original);
  expect(screen.getByRole('button', { name: '与 Agent 讨论这篇文章' })).toBeVisible();
});

vi.mock('../../../../src/features/personal-agent/agent-panel', () => ({
  AgentPanel: ({ onOpenFullPage }: { onOpenFullPage?: (href: string) => void }) => (
    <main>
      <button type="button" onClick={() => onOpenFullPage?.('/agent?c=conversation-1')}>
        侧栏展开入口
      </button>
    </main>
  ),
}));
it.each([false, true])('checks departure before expanding the article Agent sidebar: %s', async accepted => {
  const guard = vi.fn(async () => accepted);
  render(<WorkspaceShell editor={<div />} currentDocumentId="doc-1" beforeWorkspaceNavigation={guard} />);
  fireEvent.click(screen.getByRole('button', { name: '与 Agent 讨论这篇文章' }));
  fireEvent.click(await screen.findByRole('button', { name: '侧栏展开入口' }));
  await waitFor(() => expect(guard).toHaveBeenCalledOnce());
  if (accepted)
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({
        href: '/agent?c=conversation-1',
      }),
    );
  else expect(navigate).not.toHaveBeenCalled();
});
function render(ui: Parameters<typeof rtlRender>[0]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return rtlRender(ui, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}

it('cycles from the embedded Agent back to the sidebar without treating its main as a second region', async () => {
  render(<WorkspaceShell editor={<button>正文</button>} />);
  fireEvent.keyDown(window, { key: 'j', ctrlKey: true });
  const agentControl = await screen.findByRole('button', { name: '侧栏展开入口' });
  agentControl.focus();
  fireEvent.keyDown(window, { key: 'F6' });
  expect(screen.getByRole('button', { name: '搜索或执行命令' })).toHaveFocus();
});

it('preloads inactive primary navigation and bottom dock routes on hover and focus', () => {
  render(<WorkspaceShell contentLayout="home" editor={<div />} />);
  fireEvent.mouseEnter(screen.getByRole('link', { name: '首页' }));
  expect(preloadRoute).not.toHaveBeenCalled();

  fireEvent.mouseEnter(screen.getByRole('link', { name: '收集箱' }));
  expect(preloadRoute).toHaveBeenCalledWith({ to: '/captures' });

  fireEvent.focus(screen.getByRole('link', { name: 'Agent' }));
  expect(preloadRoute).toHaveBeenCalledWith({ to: '/agent' });

  fireEvent.mouseEnter(screen.getByRole('link', { name: '博客管理' }));
  expect(preloadRoute).toHaveBeenCalledWith({ to: '/publishing' });
});

it('guards bottom dock links (博客管理 / 设置 / 快速收集) with beforeWorkspaceNavigation', async () => {
  const guard = vi.fn(async () => false);
  const composeSpy = vi.fn();
  window.addEventListener('dontskb:capture-compose', composeSpy);
  try {
    render(<WorkspaceShell editor={<div />} currentDocumentId="doc-1" beforeWorkspaceNavigation={guard} />);
    fireEvent.click(screen.getByRole('link', { name: '博客管理' }));
    await waitFor(() => expect(guard).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('link', { name: '设置' }));
    await waitFor(() => expect(guard).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole('button', { name: '快速收集' }));
    await waitFor(() => expect(guard).toHaveBeenCalledTimes(3));
    expect(navigate).not.toHaveBeenCalled();
    expect(composeSpy).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('dontskb:capture-compose', composeSpy);
  }
});
