import { createEmptyDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useContext } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import { SessionBoundary } from '../../../../src/features/auth/logout-button';
import type { DocumentApi } from '../../../../src/features/documents/use-document';
import { DocumentEditor } from '../../../../src/features/editor/document-editor';
import { type AskAgentAction, AskAgentContext } from '../../../../src/features/editor/selection/ask-agent-context';
import { CollectionPanelPortal } from '../../../../src/features/shell/collection-panel-slot';
import { PageActionTrigger } from '../../../../src/features/shell/page-action-slot';
import { setReadingWidthPreference } from '../../../../src/features/workspace/reading-preference';
import { WorkspaceShell } from '../../../../src/features/workspace/workspace-shell';
import { matchMediaStub } from '../../../support/match-media';

function mockViewport(width: number) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: matchMediaStub(media =>
      media === '(min-width: 768px)' ? width >= 768 : media === '(min-width: 1180px)' ? width >= 1180 : false,
    ),
  });
}

beforeEach(() => {
  window.localStorage.clear();
  mockViewport(1440);
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('uses fixed-width navigation and persists the new collapse preference', async () => {
  const view = render(<WorkspaceShell editor={<div />} />);
  expect(screen.queryByRole('separator', { name: '调整页面列表宽度' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '折叠侧栏' }));
  expect(localStorage.getItem('dontskb:shell-sidebar-collapsed')).toBe('true');
  view.unmount();
  render(<WorkspaceShell editor={<div />} />);
  expect(screen.getByRole('button', { name: '展开侧栏' })).toBeVisible();
});

it.each([1280, 375])('places every page action inside one more button at %ipx', async width => {
  mockViewport(width);
  render(
    <WorkspaceShell
      editor={<div />}
      currentPageAction={
        <PageActionTrigger>
          <button>发布</button>
        </PageActionTrigger>
      }
    />,
  );
  const top = within(screen.getByRole('banner'));
  expect(top.getAllByRole('button', { name: /更多/ })).toHaveLength(1);
  expect(top.queryByRole('button', { name: '发布' })).not.toBeInTheDocument();
  await userEvent.click(top.getByRole('button', { name: /更多/ }));
  expect(
    await within(await screen.findByRole('dialog', { name: '更多页面操作' })).findByRole('button', { name: '发布' }),
  ).toBeVisible();
});

it('keeps writing space central while both context panels can collapse', async () => {
  render(<WorkspaceShell editor={<div aria-label="正文编辑器" />} />);

  expect(screen.getByRole('navigation', { name: '主导航' })).toBeVisible();
  expect(screen.getByLabelText('正文编辑器')).toBeVisible();
  expect(screen.queryByRole('complementary', { name: '页面详情' })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: '展开页面详情' }));
  expect(screen.getByRole('complementary', { name: '页面详情' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: '折叠侧栏' }));
  await userEvent.click(screen.getByRole('button', { name: '收起页面详情' }));

  expect(screen.queryByRole('navigation', { name: '主导航' })).not.toBeInTheDocument();
  expect(screen.queryByRole('complementary', { name: '页面详情' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('正文编辑器')).toBeVisible();
});

it('retains an explicit preference to keep page details expanded', async () => {
  const view = render(<WorkspaceShell editor={<div />} />);
  await userEvent.click(screen.getByRole('button', { name: '展开页面详情' }));
  expect(localStorage.getItem('dontskb:shell-right-panel')).toBe('details');
  view.unmount();
  render(<WorkspaceShell editor={<div />} />);
  expect(screen.getByRole('complementary', { name: '页面详情' })).toBeVisible();
});

it('persists the reading width without replacing the editor', async () => {
  const editor = <div data-testid="stable-editor" />;
  const { unmount } = render(<WorkspaceShell currentDocumentId="doc-1" editor={editor} />);
  const originalEditor = screen.getByTestId('stable-editor');
  expect(screen.getByRole('article')).toHaveAttribute('data-reading-width', 'standard');

  act(() => setReadingWidthPreference('wide'));
  expect(screen.getByRole('article')).toHaveAttribute('data-reading-width', 'wide');
  expect(screen.getByTestId('stable-editor')).toBe(originalEditor);
  expect(localStorage.getItem('dontskb:reading-width')).toBe('wide');

  unmount();
  render(<WorkspaceShell currentDocumentId="doc-1" editor={<div />} />);
  expect(screen.getByRole('article')).toHaveAttribute('data-reading-width', 'wide');
});

it('keeps narrow overlays mutually exclusive and preserves the editor after closure', async () => {
  mockViewport(719);
  const user = userEvent.setup();

  render(<WorkspaceShell editor={<div aria-label="正文编辑器" />} />);

  expect(screen.queryByRole('dialog', { name: '侧栏导航' })).not.toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: '页面详情' })).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: '打开侧栏' }));
  expect(screen.getByRole('dialog', { name: '侧栏导航' })).toBeVisible();
  expect(screen.queryByRole('dialog', { name: '页面详情' })).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: '关闭' }));
  await user.click(screen.getByRole('button', { name: '展开页面详情' }));
  expect(screen.queryByRole('dialog', { name: '侧栏导航' })).not.toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: '页面详情' })).toBeVisible();

  await user.click(screen.getByRole('button', { name: '关闭页面详情面板' }));
  expect(screen.queryByRole('dialog', { name: '页面详情' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('正文编辑器')).toBeVisible();
});

it('keeps the medium context overlay closed until explicitly opened', async () => {
  mockViewport(1024);
  const user = userEvent.setup();

  render(<WorkspaceShell editor={<div aria-label="正文编辑器" />} />);

  expect(screen.queryByRole('dialog', { name: '页面详情' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '展开页面详情' })).toBeVisible();
  expect(screen.getByLabelText('保存状态')).toBeVisible();
  expect(screen.getByLabelText('正文编辑器')).toBeVisible();

  await user.click(screen.getByRole('button', { name: '展开页面详情' }));
  expect(screen.getByRole('dialog', { name: '页面详情' })).toBeVisible();

  await user.click(screen.getByRole('button', { name: '关闭页面详情面板' }));
  expect(screen.queryByRole('dialog', { name: '页面详情' })).not.toBeInTheDocument();
});

it('dismisses a narrow panel with Escape and restores its reveal button, or by clicking the backdrop', async () => {
  mockViewport(375);
  const user = userEvent.setup();
  render(<WorkspaceShell editor={<button>Writing area</button>} />);
  await user.click(screen.getByRole('button', { name: '打开侧栏' }));
  await waitFor(() =>
    expect(screen.getByRole('dialog', { name: '侧栏导航' })).toContainElement(document.activeElement as HTMLElement),
  );
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog', { name: '侧栏导航' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '打开侧栏' })).toHaveFocus();
  await user.click(screen.getByRole('button', { name: '展开页面详情' }));
  await user.click(document.querySelector('[data-slot="sheet-overlay"]')!);
  expect(screen.queryByRole('dialog', { name: '页面详情' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '展开页面详情' })).toHaveFocus();
});

it('does not dismiss the panel for a composing Escape', async () => {
  mockViewport(375);
  const user = userEvent.setup();
  render(<WorkspaceShell editor={<div />} />);
  await user.click(screen.getByRole('button', { name: '打开侧栏' }));
  fireEvent.keyDown(window, { key: 'Escape', isComposing: true });
  expect(screen.getByRole('dialog', { name: '侧栏导航' })).toBeVisible();
});

it('shows the current document and save status without adding dashboard chrome', () => {
  render(
    <WorkspaceShell editor={<div aria-label="正文编辑器" />} documentTitle="Recovered notes" saveStatus="offline" />,
  );

  expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveValue('Recovered notes');
  expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveAttribute('aria-readonly', 'true');
  expect(screen.getByLabelText('保存状态')).toHaveTextContent('尚未同步');
});

it('consolidates workspace utilities and checkpoints departures', async () => {
  const trashApi = {
    list: vi.fn(async () => ({ items: [], total: 0, page: 1, pageSize: 50 })),
    restore: vi.fn(),
    trash: vi.fn(),
  };
  const guardDeparture = vi.fn(async () => true);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionBoundary session={{ hasSession: async () => true }}>
        <WorkspaceShell editor={<div />} trashApi={trashApi} beforeWorkspaceNavigation={guardDeparture} />
      </SessionBoundary>
    </QueryClientProvider>,
  );

  const trigger = screen.getByRole('button', { name: '账户与设置' });
  expect(screen.queryByRole('button', { name: '回收站' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '设置' })).not.toBeInTheDocument();
  expect(screen.queryByRole('menu', { name: '账户菜单' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /键盘快捷键/ })).not.toBeInTheDocument();
  await userEvent.click(trigger);
  await userEvent.click(screen.getByRole('menuitem', { name: '回收站' }));
  expect(screen.queryByRole('menu', { name: '账户菜单' })).not.toBeInTheDocument();
  await waitFor(() => expect(guardDeparture).toHaveBeenCalledOnce());
  expect(screen.queryByRole('dialog', { name: '回收站' })).not.toBeInTheDocument();

  await userEvent.click(trigger);
  const settings = screen.getByRole('menuitem', { name: '设置' });
  expect(settings).toBeVisible();
  expect(screen.queryByRole('button', { name: '导入 Markdown' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '导出 Markdown 与附件' })).not.toBeInTheDocument();
  await userEvent.click(settings);
  await waitFor(() => expect(guardDeparture).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole('menu', { name: '账户菜单' })).not.toBeInTheDocument();
});

it('uses a multiline title textbox so a long mobile title remains readable', () => {
  const rename = vi.fn();
  const title = '这是一个在手机宽度下仍然需要完整显示的很长页面标题';
  render(
    <WorkspaceShell editor={<div aria-label="正文编辑器" />} documentTitle={title} onDocumentTitleChange={rename} />,
  );

  const titleEditor = screen.getByRole('textbox', { name: '页面标题' });
  expect(titleEditor.tagName).toBe('TEXTAREA');
  expect(titleEditor).toHaveValue(title);
});

it.each([1440, 375])('opens a page at %ipx and closes the panel only on narrow screens', async width => {
  mockViewport(width);
  const openDocument = vi.fn();
  const snapshot = {
    id: 'doc-1',
    workspaceId: 'workspace-1',
    title: 'Server page',
    content: createEmptyDocument('block-1'),
    contentSchemaVersion: 10 as const,
    revision: 1,
    updatedAt: '2026-09-05T00:00:00.000Z',
  };
  const api: DocumentApi = {
    getDocument: async () => snapshot,
    updateDocument: async ({ baseRevision }) => ({ revision: baseRevision + 1 }),
    createDocument: async () => snapshot,
    listDocumentTree: async () => [
      {
        id: snapshot.id,
        workspaceId: snapshot.workspaceId,
        title: snapshot.title,
        parentId: null,
        sortOrder: 'a',
        revision: snapshot.revision,
      },
    ],
    listBacklinks: async () => [],
    moveDocument: async input => [
      {
        ...snapshot,
        id: snapshot.id,
        workspaceId: snapshot.workspaceId,
        title: snapshot.title,
        parentId: input.targetParentId,
        sortOrder: 'a',
        revision: snapshot.revision,
      },
    ],
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <WorkspaceShell
        editor={<div aria-label="正文编辑器" />}
        api={api}
        workspaceId="workspace-1"
        currentDocumentId="doc-1"
        onOpenDocument={openDocument}
      />
    </QueryClientProvider>,
  );

  if (width === 375) await userEvent.click(screen.getByRole('button', { name: '打开侧栏' }));
  const page = await screen.findByRole('button', { name: 'Server page' });
  expect(page).toHaveAttribute('aria-current', 'page');
  await userEvent.click(page);
  expect(openDocument).toHaveBeenCalledWith('doc-1', undefined);
  expect(screen.getByRole('navigation', { name: '主导航' })).toBeVisible();
});

it('opens the workspace search dialog from the real sidebar action', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <WorkspaceShell editor={<div aria-label="正文编辑器" />} />
    </QueryClientProvider>,
  );

  await userEvent.click(screen.getByRole('button', { name: '搜索或执行命令' }));

  expect(await screen.findByRole('dialog', { name: '命令面板' })).toBeVisible();
  expect(screen.getByRole('combobox', { name: '搜索页面、卡片或命令' })).toHaveFocus();
});

it('opens the real workspace palette with Cmd/Ctrl+K before it has mounted', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <WorkspaceShell editor={<div aria-label="正文编辑器" />} />
    </QueryClientProvider>,
  );

  expect(screen.queryByRole('dialog', { name: '命令面板' })).not.toBeInTheDocument();
  fireEvent.keyDown(window, { key: 'k', metaKey: true });

  expect(await screen.findByRole('dialog', { name: '命令面板' })).toBeVisible();
  expect(screen.getByRole('combobox', { name: '搜索页面、卡片或命令' })).toHaveFocus();
});

it('restores the real sidebar search trigger after Escape closes the dialog', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <WorkspaceShell editor={<div aria-label="正文编辑器" />} />
    </QueryClientProvider>,
  );
  const trigger = screen.getByRole('button', { name: '搜索或执行命令' });

  await userEvent.click(trigger);
  expect(await screen.findByRole('combobox', { name: '搜索页面、卡片或命令' })).toHaveFocus();
  await userEvent.keyboard('{Escape}');

  expect(screen.queryByRole('dialog', { name: '命令面板' })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

it('keeps global navigation mounted while the document outline belongs to page details', async () => {
  const open = vi.fn();
  render(
    <WorkspaceShell
      currentDocumentId="doc-1"
      documentContent={{
        type: 'doc',
        content: [
          { type: 'heading', attrs: { blockId: 'section-1', level: 2 }, content: [{ type: 'text', text: '阅读章节' }] },
        ],
      }}
      onOpenDocument={open}
      editor={<button>正文中的操作</button>}
    />,
  );
  const tree = await screen.findByRole('tree', { name: '工作区页面' });
  await userEvent.click(screen.getByRole('button', { name: '展开页面详情' }));
  await userEvent.click(await screen.findByRole('tab', { name: '目录' }));
  await userEvent.click(screen.getByRole('button', { name: '阅读章节' }));
  expect(open).toHaveBeenCalledWith('doc-1', 'section-1');
  expect(screen.getByRole('tree', { name: '工作区页面' })).toBe(tree);
  await userEvent.click(screen.getByRole('button', { name: '正文中的操作' }));
  expect(screen.getByRole('navigation', { name: '本文目录' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '本文目录' })).not.toBeInTheDocument();
});

it('closes the mobile directory after selecting a heading', async () => {
  mockViewport(390);
  const open = vi.fn();
  render(
    <WorkspaceShell
      currentDocumentId="doc-1"
      onOpenDocument={open}
      documentContent={{
        type: 'doc',
        content: [
          { type: 'heading', attrs: { blockId: 'h-1', level: 1 }, content: [{ type: 'text', text: '移动目录' }] },
        ],
      }}
      editor={<div />}
    />,
  );
  fireEvent.click(screen.getByLabelText('更多页面操作'));
  await userEvent.click(await screen.findByRole('button', { name: '页面详情' }));
  await userEvent.click(await screen.findByRole('tab', { name: '目录' }));
  await userEvent.click(screen.getByRole('button', { name: '移动目录' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '页面详情' })).toBeNull());
  expect(open).toHaveBeenCalledWith('doc-1', 'h-1');
});

it('keeps the shared primary navigation across knowledge and inbox views', () => {
  const view = render(<WorkspaceShell contentLayout="home" editor={<div />} />);
  expect(screen.getByRole('navigation', { name: '主导航' })).toBeVisible();
  expect(screen.getByRole('link', { name: '知识库' })).toHaveAttribute('aria-current', 'page');
  expect(screen.queryByRole('link', { name: '设置' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '个人 Agent' })).not.toBeInTheDocument();
  view.rerender(<WorkspaceShell contentLayout="collection" editor={<div />} />);
  expect(screen.getByRole('link', { name: '收集箱' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getAllByRole('link', { name: '收集箱' })).toHaveLength(1);
});
function render(ui: Parameters<typeof rtlRender>[0]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return rtlRender(ui, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}

it('keeps nested search focus inside the mobile drawer and restores its trigger after Escape', async () => {
  mockViewport(375);
  render(<WorkspaceShell editor={<div />} />);
  await userEvent.click(screen.getByRole('button', { name: '打开侧栏' }));
  const trigger = screen.getByRole('button', { name: '搜索或执行命令' });
  await userEvent.click(trigger);
  expect(await screen.findByRole('combobox', { name: '搜索页面、卡片或命令' })).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  expect(screen.getByRole('dialog', { name: '侧栏导航' })).toBeVisible();
  expect(trigger).toHaveFocus();
});

it('routes palette destinations through departure protection and writes theme preferences', async () => {
  const guard = vi.fn(async () => false);
  render(<WorkspaceShell editor={<div />} beforeWorkspaceNavigation={guard} />);
  fireEvent.keyDown(window, { key: 'k', metaKey: true });
  await userEvent.click(await screen.findByRole('option', { name: '收集箱' }));
  expect(guard).toHaveBeenCalledOnce();
  fireEvent.keyDown(window, { key: 'k', metaKey: true });
  await userEvent.click(await screen.findByRole('option', { name: '暗色' }));
  expect(localStorage.getItem('dontskb:theme')).toBe('dark');
  fireEvent.keyDown(window, { key: 'k', metaKey: true });
  expect(await screen.findByRole('option', { name: /暗色.*当前外观/ })).toBeVisible();
});
it('routes mobile destinations through departure protection and opens search', async () => {
  mockViewport(375);
  const guard = vi.fn(async () => false);
  render(<WorkspaceShell editor={<div />} beforeWorkspaceNavigation={guard} />);
  await userEvent.click(screen.getByRole('link', { name: '收集箱' }));
  expect(guard).toHaveBeenCalledOnce();
  await userEvent.click(screen.getByRole('button', { name: '搜索' }));
  expect(await screen.findByRole('dialog', { name: '命令面板' })).toBeVisible();
});

it('keeps the search URL untouched when selecting a result and clears it when dismissed', async () => {
  const changeQuery = vi.fn(),
    openDocument = vi.fn();
  render(
    <WorkspaceShell
      editor={<div />}
      searchQuery="notes"
      onSearchQueryChange={changeQuery}
      onOpenDocument={openDocument}
      searchApi={{
        searchDocuments: async () => ({
          items: [
            {
              type: 'document',
              documentId: 'target',
              title: 'notes',
              snippet: 'matched',
              sourceBlockId: 'block',
              matchedBy: 'body',
              score: 1,
              updatedAt: '2026-11-08',
            },
          ],
          nextCursor: null,
        }),
      }}
    />,
  );
  await userEvent.click(await screen.findByRole('option', { name: /notes/ }));
  expect(openDocument).toHaveBeenCalledWith('target', 'block');
  expect(changeQuery).not.toHaveBeenCalled();
  fireEvent.keyDown(window, { key: 'k', metaKey: true });
  await userEvent.keyboard('{Escape}');
  expect(changeQuery).toHaveBeenCalledWith(undefined);
});

it('shows an unnamed title in the mobile top bar when the stored title is blank', () => {
  mockViewport(375);
  render(<WorkspaceShell editor={<div />} documentTitle="" />);
  expect(screen.getByRole('banner')).toHaveTextContent('未命名页面');
});

it('lets a keyboard user reach mobile secondary actions and closes more when opening details', async () => {
  mockViewport(375);
  render(<WorkspaceShell editor={<div />} />);
  await userEvent.click(screen.getByRole('button', { name: '更多页面操作' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '页面详情' })).toHaveFocus());
  await userEvent.keyboard('{Enter}');
  expect(screen.getByRole('complementary', { name: '页面详情' })).toBeVisible();
  expect(screen.queryByRole('dialog', { name: '更多页面操作' })).not.toBeInTheDocument();
});

it('hands focus to the import dialog opened by a palette command', async () => {
  render(<WorkspaceShell editor={<div />} />);
  fireEvent.keyDown(window, { key: 'k', metaKey: true });
  await userEvent.click(await screen.findByRole('option', { name: '导入 Markdown' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '选择文件' })).toHaveFocus());
});

it('provides Ask Agent on document pages and keeps an open Agent panel open', async () => {
  function Probe() {
    const context = useContext(AskAgentContext);
    return context ? (
      <button onClick={() => context.askAgent({ text: '选区', from: 1, to: 3 })}>选区问 Agent</button>
    ) : (
      <span>无选区 Agent</span>
    );
  }
  const view = render(<WorkspaceShell editor={<Probe />} />);
  await userEvent.click(screen.getByRole('button', { name: '选区问 Agent' }));
  expect(screen.getByRole('complementary', { name: 'Agent' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: '选区问 Agent' }));
  expect(screen.getByRole('complementary', { name: 'Agent' })).toBeVisible();
  view.rerender(<WorkspaceShell contentLayout="collection" editor={<Probe />} />);
  expect(screen.queryByRole('button', { name: '选区问 Agent' })).not.toBeInTheDocument();
});

it('renders collection sidebar context only for collection layouts', () => {
  const view = render(
    <WorkspaceShell contentLayout="collection" sidebarContext={<div>收集箱筛选上下文</div>} editor={<div />} />,
  );
  expect(screen.getByText('收集箱筛选上下文')).toBeVisible();
  view.unmount();
  render(<WorkspaceShell sidebarContext={<div>收集箱筛选上下文</div>} editor={<div />} />);
  expect(screen.queryByText('收集箱筛选上下文')).not.toBeInTheDocument();
});

it('keeps collection detail form mounted through parent renders and closes its portal', async () => {
  const onClose = vi.fn();
  function Detail({ open }: { open: boolean }) {
    return (
      <CollectionPanelPortal request={open ? { label: '收集详情', onClose } : null}>
        <input autoFocus aria-label="面板备注" defaultValue="原始备注" />
      </CollectionPanelPortal>
    );
  }
  const view = render(<WorkspaceShell contentLayout="collection" editor={<Detail open />} />);
  const input = await screen.findByRole('textbox', { name: '面板备注' });
  expect(input).toHaveFocus();
  fireEvent.change(input, { target: { value: '未保存备注' } });
  view.rerender(<WorkspaceShell contentLayout="collection" editor={<Detail open />} />);
  expect(screen.getByRole('textbox', { name: '面板备注' })).toBe(input);
  expect(input).toHaveValue('未保存备注');
  view.rerender(<WorkspaceShell contentLayout="collection" editor={<Detail open={false} />} />);
  await waitFor(() => expect(screen.queryByRole('complementary', { name: '收集详情' })).not.toBeInTheDocument());
});

it('preserves the collection detail form when crossing the panel overlay breakpoint', async () => {
  let width = 1280;
  const listeners = new Set<() => void>();
  vi.stubGlobal(
    'matchMedia',
    vi.fn((media: string) => ({
      get matches() {
        return media === '(min-width: 768px)' ? width >= 768 : media === '(min-width: 1180px)' ? width >= 1180 : false;
      },
      media,
      addEventListener: (_name: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_name: string, listener: () => void) => listeners.delete(listener),
    })),
  );
  try {
    render(
      <WorkspaceShell
        contentLayout="collection"
        editor={
          <CollectionPanelPortal request={{ label: '收集详情', onClose: vi.fn() }}>
            <input aria-label="跨断点备注" defaultValue="" />
          </CollectionPanelPortal>
        }
      />,
    );
    const input = await screen.findByRole('textbox', { name: '跨断点备注' });
    fireEvent.change(input, { target: { value: '不可丢失的草稿' } });
    act(() => {
      width = 900;
      for (const listener of listeners) listener();
    });
    await waitFor(() => expect(screen.getByRole('textbox', { name: '跨断点备注' })).toBe(input));
    expect(input).toHaveValue('不可丢失的草稿');
    act(() => {
      width = 1280;
      for (const listener of listeners) listener();
    });
    await waitFor(() => expect(screen.getByRole('textbox', { name: '跨断点备注' })).toBe(input));
  } finally {
    vi.unstubAllGlobals();
  }
});

it('renders the current collection state as its top bar title', () => {
  const view = render(<WorkspaceShell contentLayout="collection" collectionTitle="未整理" editor={<div />} />);
  expect(screen.getByText('未整理')).toBeVisible();
  expect(document.title).toBe('收集箱');
  view.rerender(<WorkspaceShell contentLayout="collection" collectionTitle="已归档" editor={<div />} />);
  expect(screen.getByText('已归档')).toBeVisible();
  expect(screen.queryByText('未整理')).not.toBeInTheDocument();
});

it('updates top bar scroll state at 48px threshold and supports focus mode with Cmd+Shift+F and safe Escape', async () => {
  render(
    <WorkspaceShell currentDocumentId="doc-1" documentTitle="写作文档" editor={<input aria-label="输入测试" />} />,
  );

  const banner = screen.getByRole('banner');
  expect(banner).toHaveAttribute('data-scrolled', 'false');
  const main = screen.getByRole('main');
  fireEvent.scroll(main, { target: { scrollTop: 64 } });
  expect(banner).toHaveAttribute('data-scrolled', 'true');
  fireEvent.scroll(main, { target: { scrollTop: 12 } });
  expect(banner).toHaveAttribute('data-scrolled', 'false');

  fireEvent.keyDown(window, { key: 'f', metaKey: true, shiftKey: true });
  expect(screen.getByRole('button', { name: '退出专注模式' })).toBeVisible();
  expect(screen.queryByRole('banner')).not.toBeInTheDocument();

  const input = screen.getByRole('textbox', { name: '输入测试' });
  input.focus();
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.getByRole('button', { name: '退出专注模式' })).toBeVisible();

  input.blur();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('button', { name: '退出专注模式' })).not.toBeInTheDocument();
  expect(screen.getByRole('banner')).toBeVisible();
});

it('switches smoothly between page details and Agent from the right panel header', async () => {
  render(<WorkspaceShell currentDocumentId="doc-1" editor={<div />} />);
  await userEvent.click(screen.getByRole('button', { name: '展开页面详情' }));
  expect(screen.getByRole('complementary', { name: '页面详情' })).toBeVisible();

  await userEvent.click(await screen.findByRole('button', { name: '切换到 Agent 面板' }));
  expect(screen.getByRole('complementary', { name: 'Agent' })).toBeVisible();

  await userEvent.click(screen.getByRole('button', { name: '切换到页面详情' }));
  expect(screen.getByRole('complementary', { name: '页面详情' })).toBeVisible();
});

it('wires insertIntoDocument (cursor, append, replace, undoable) and createPageFromAnswer into AskAgentContext', async () => {
  const onChange = vi.fn();
  const onOpenDocument = vi.fn();
  const createdDoc = {
    id: 'created-ai-doc',
    workspaceId: 'ws-1',
    title: '架构摘要',
    content: createEmptyDocument('created-block'),
    contentSchemaVersion: 10 as const,
    revision: 1,
    updatedAt: '2026-11-21T00:00:00.000Z',
  };
  const createDocument = vi.fn(async () => createdDoc);
  const api: DocumentApi = {
    getDocument: async () => createdDoc,
    updateDocument: async ({ baseRevision }) => ({ revision: baseRevision + 1 }),
    createDocument,
    listDocumentTree: async () => [],
    moveDocument: async () => [],
    listBacklinks: async () => [],
  };

  const capturedAgent: { current: AskAgentAction | null } = { current: null };
  function CaptureAgentContext() {
    capturedAgent.current = useContext(AskAgentContext);
    return null;
  }

  const initialContent = {
    type: 'doc' as const,
    content: [
      {
        type: 'paragraph' as const,
        attrs: { blockId: 'p-1' },
        content: [{ type: 'text' as const, text: 'Hello world' }],
      },
    ],
  };

  render(
    <QueryClientProvider client={new QueryClient()}>
      <WorkspaceShell
        currentDocumentId="doc-live"
        documentTitle="测试文档"
        documentRevision={1}
        api={api}
        onOpenDocument={onOpenDocument}
        editor={
          <>
            <CaptureAgentContext />
            <DocumentEditor documentId="doc-live" content={initialContent} onChange={onChange} />
          </>
        }
      />
    </QueryClientProvider>,
  );

  await waitFor(() => expect(capturedAgent.current?.insertIntoDocument).toBeDefined());
  expect(capturedAgent.current?.createPageFromAnswer).toBeDefined();

  const textbox = screen.getByRole('textbox', { name: '正文编辑器' }) as HTMLElement & {
    editor: {
      commands: {
        setTextSelection: (range: { from: number; to: number } | number) => void;
        undo: () => boolean;
      };
      getText: () => string;
    };
  };

  // 1) replace selection
  act(() => {
    textbox.editor.commands.setTextSelection({ from: 7, to: 12 });
  });
  await act(async () => {
    await capturedAgent.current?.insertIntoDocument?.('**Antigravity**', 'replace');
  });
  expect(textbox.textContent).toBe('Hello Antigravity');
  expect(textbox.querySelector('strong')).toHaveTextContent('Antigravity');
  expect(onChange).toHaveBeenCalled();

  // Undo restores original text cleanly
  act(() => {
    textbox.editor.commands.undo();
  });
  expect(textbox.textContent).toBe('Hello world');

  // 2) append markdown block at end of document
  await act(async () => {
    await capturedAgent.current?.insertIntoDocument?.('## 总结\n\n- 要点一', 'append');
  });
  expect(textbox.querySelector('h2')).toHaveTextContent('总结');
  expect(textbox.querySelector('li')).toHaveTextContent('要点一');

  // 3) insert at cursor
  act(() => {
    textbox.editor.commands.setTextSelection(6);
  });
  await act(async () => {
    await capturedAgent.current?.insertIntoDocument?.('，补充内容', 'cursor');
  });
  expect(textbox.querySelector('p')).toHaveTextContent('Hello，补充内容 world');

  // 4) createPageFromAnswer parses markdown, derives title, creates and opens document
  await act(async () => {
    await capturedAgent.current?.createPageFromAnswer?.('# 架构摘要\n\n这是 Agent 生成的文档正文。');
  });
  expect(createDocument).toHaveBeenCalledWith(
    expect.objectContaining({
      title: '架构摘要',
      parentId: null,
      content: expect.objectContaining({ type: 'doc' }),
    }),
  );
  expect(onOpenDocument).toHaveBeenCalledWith('created-ai-doc');
});

it.each(['home', 'all-docs', 'collection'] as const)(
  'renders a consistent Agent (Cmd+J) trigger in the TopBar for %s layout',
  async contentLayout => {
    render(<WorkspaceShell contentLayout={contentLayout} editor={<div />} />);
    const trigger = screen.getByRole('button', { name: '打开 Agent 面板' });
    expect(trigger).toBeVisible();
    await userEvent.click(trigger);
    expect(screen.getByRole('complementary', { name: 'Agent' })).toBeVisible();
  },
);

it('waits until documentLoading and documentPreparing finish before restoring readingReturnAnchorKey', async () => {
  const anchorKey = 'dontskb:reading-return-anchor';
  window.sessionStorage.setItem(
    anchorKey,
    JSON.stringify({ documentId: 'doc-return', blockId: 'b-target', offset: 120, scrollY: 320 }),
  );
  const view = render(
    <WorkspaceShell
      currentDocumentId="doc-return"
      documentLoading
      documentPreparing
      editor={<div data-blockid="b-target" />}
    />,
  );
  expect(window.sessionStorage.getItem(anchorKey)).not.toBeNull();

  view.rerender(
    <WorkspaceShell
      currentDocumentId="doc-return"
      documentLoading={false}
      documentPreparing
      editor={<div data-blockid="b-target" />}
    />,
  );
  expect(window.sessionStorage.getItem(anchorKey)).not.toBeNull();

  view.rerender(
    <WorkspaceShell
      currentDocumentId="doc-return"
      documentLoading={false}
      documentPreparing={false}
      editor={<div data-blockid="b-target" />}
    />,
  );
  await waitFor(() => expect(window.sessionStorage.getItem(anchorKey)).toBeNull());
});
