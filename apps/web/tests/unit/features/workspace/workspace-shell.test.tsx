import { createEmptyDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, vi } from 'vitest';
import { SessionBoundary } from '../../../../src/features/auth/logout-button';
import type { DocumentApi } from '../../../../src/features/documents/use-document';
import type { WorkspaceExportApi } from '../../../../src/features/exports/export-api';
import type { WorkspaceImportApi } from '../../../../src/features/imports/import-api';
import { WorkspaceShell } from '../../../../src/features/workspace/workspace-shell';
import { matchMediaStub } from '../../../support/match-media';

function mockViewport(width: number) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: matchMediaStub(media =>
      media === '(max-width: 719px)'
        ? width <= 719
        : media === '(min-width: 720px) and (max-width: 1439px)'
          ? width >= 720 && width <= 1439
          : false,
    ),
  });
}

function documentApi(): DocumentApi {
  const snapshot = {
    id: 'doc-1',
    workspaceId: 'workspace-1',
    title: 'Home page',
    content: createEmptyDocument('block-1'),
    contentSchemaVersion: 2 as const,
    revision: 1,
    updatedAt: '2026-09-08T00:00:00.000Z',
  };
  return {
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
    moveDocument: async input => ({
      ...snapshot,
      parentId: input.targetParentId,
      sortOrder: 'a',
      revision: input.baseRevision + 1,
    }),
  };
}

beforeEach(() => {
  window.localStorage.clear();
  mockViewport(1440);
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('adjusts the sidebar with the keyboard and restores its saved width', async () => {
  const { unmount } = render(<WorkspaceShell editor={<div />} />);
  const separator = screen.getByRole('separator', { name: '调整页面列表宽度' });
  expect(separator).toHaveAttribute('aria-valuenow', '248');
  fireEvent.keyDown(separator, { key: 'ArrowRight' });
  expect(separator).toHaveAttribute('aria-valuenow', '258');
  expect(localStorage.getItem('dontskb:page-tree-width')).toBe('258');
  unmount();
  render(<WorkspaceShell editor={<div />} />);
  const restored = screen.getByRole('separator', { name: '调整页面列表宽度' });
  expect(restored).toHaveAttribute('aria-valuenow', '258');
  fireEvent.keyDown(restored, { key: 'Home' });
  fireEvent.keyDown(restored, { key: 'ArrowLeft' });
  expect(restored).toHaveAttribute('aria-valuenow', '220');
  fireEvent.doubleClick(restored);
  expect(restored).toHaveAttribute('aria-valuenow', '248');
});

it('ignores invalid saved widths and hides the resize handle on narrow screens', () => {
  localStorage.setItem('dontskb:page-tree-width', '99999');
  const { unmount } = render(<WorkspaceShell editor={<div />} />);
  expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '248');
  unmount();
  mockViewport(375);
  render(<WorkspaceShell editor={<div />} />);
  fireEvent.click(screen.getByRole('button', { name: '展开页面列表' }));
  expect(screen.queryByRole('separator')).not.toBeInTheDocument();
});

it('keeps writing space central while both context panels can collapse', async () => {
  render(<WorkspaceShell editor={<div aria-label="正文编辑器" />} />);

  expect(screen.getByRole('navigation', { name: '页面列表' })).toBeVisible();
  expect(screen.getByLabelText('正文编辑器')).toBeVisible();
  expect(screen.queryByRole('complementary', { name: '页面详情' })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: '展开页面详情' }));
  expect(screen.getByRole('complementary', { name: '页面详情' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: '收起页面列表' }));
  await userEvent.click(screen.getByRole('button', { name: '收起页面详情' }));

  expect(screen.queryByRole('navigation', { name: '页面列表' })).not.toBeInTheDocument();
  expect(screen.queryByRole('complementary', { name: '页面详情' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('正文编辑器')).toBeVisible();
});

it('retains an explicit preference to keep page details expanded', async () => {
  const view = render(<WorkspaceShell editor={<div />} />);
  await userEvent.click(screen.getByRole('button', { name: '展开页面详情' }));
  expect(localStorage.getItem('dontskb:context-panel-collapsed')).toBe('false');
  view.unmount();
  render(<WorkspaceShell editor={<div />} />);
  expect(screen.getByRole('complementary', { name: '页面详情' })).toBeVisible();
});

it('persists the reading width without replacing the editor', async () => {
  const editor = <div data-testid="stable-editor" />;
  const { unmount } = render(<WorkspaceShell currentDocumentId="doc-1" editor={editor} />);
  const originalEditor = screen.getByTestId('stable-editor');
  expect(screen.getByRole('article')).toHaveAttribute('data-reading-width', 'standard');

  await userEvent.click(screen.getByRole('button', { name: '宽版' }));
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

  expect(screen.queryByRole('navigation', { name: '页面列表' })).not.toBeInTheDocument();
  expect(screen.queryByRole('complementary', { name: '页面详情' })).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: '展开页面列表' }));
  expect(screen.getByRole('navigation', { name: '页面列表' })).toBeVisible();
  expect(screen.queryByRole('complementary', { name: '页面详情' })).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: '展开页面详情' }));
  expect(screen.queryByRole('navigation', { name: '页面列表' })).not.toBeInTheDocument();
  expect(screen.getByRole('complementary', { name: '页面详情' })).toBeVisible();

  await user.click(screen.getByRole('button', { name: '收起页面详情' }));
  expect(screen.queryByRole('complementary', { name: '页面详情' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('正文编辑器')).toBeVisible();
});

it('keeps the medium context overlay closed until explicitly opened', async () => {
  mockViewport(1280);
  const user = userEvent.setup();

  render(<WorkspaceShell editor={<div aria-label="正文编辑器" />} />);

  expect(screen.queryByRole('complementary', { name: '页面详情' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '展开页面详情' })).toBeVisible();
  expect(screen.getByLabelText('保存状态')).toBeVisible();
  expect(screen.getByLabelText('正文编辑器')).toBeVisible();

  await user.click(screen.getByRole('button', { name: '展开页面详情' }));
  expect(screen.getByRole('complementary', { name: '页面详情' })).toBeVisible();

  await user.click(screen.getByRole('button', { name: '收起页面详情' }));
  expect(screen.queryByRole('complementary', { name: '页面详情' })).not.toBeInTheDocument();
});

it('dismisses a narrow panel with Escape and restores its reveal button, or by clicking the writing area', async () => {
  mockViewport(375);
  const user = userEvent.setup();
  render(<WorkspaceShell editor={<button>Writing area</button>} />);
  await user.click(screen.getByRole('button', { name: '展开页面列表' }));
  expect(screen.getByRole('button', { name: '收起页面列表' })).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('navigation', { name: '页面列表' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '展开页面列表' })).toHaveFocus();
  await user.click(screen.getByRole('button', { name: '展开页面详情' }));
  await user.click(screen.getByRole('button', { name: 'Writing area' }));
  expect(screen.queryByRole('complementary', { name: '页面详情' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Writing area' })).toHaveFocus();
});

it('does not dismiss the panel for a composing Escape', async () => {
  mockViewport(375);
  const user = userEvent.setup();
  render(<WorkspaceShell editor={<div />} />);
  await user.click(screen.getByRole('button', { name: '展开页面列表' }));
  fireEvent.keyDown(window, { key: 'Escape', isComposing: true });
  expect(screen.getByRole('navigation', { name: '页面列表' })).toBeVisible();
});

it('shows the current document and save status without adding dashboard chrome', () => {
  render(
    <WorkspaceShell editor={<div aria-label="正文编辑器" />} documentTitle="Recovered notes" saveStatus="offline" />,
  );

  expect(screen.getByRole('heading', { name: 'Recovered notes' })).toBeVisible();
  expect(screen.getByLabelText('保存状态')).toHaveTextContent('尚未同步');
});

it('opens export outside the account menu and restores focus with a quiet success status', async () => {
  const download = vi.fn(async () => ({ filename: 'home.zip', blob: new Blob(['home']) }));
  const exportApi: WorkspaceExportApi = { download };
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionBoundary session={{ hasSession: async () => true }}>
        <WorkspaceShell
          editor={<div aria-label="current editor">Home</div>}
          api={documentApi()}
          exportApi={exportApi}
        />
      </SessionBoundary>
    </QueryClientProvider>,
  );

  const trigger = screen.getByRole('button', { name: '账号菜单' });
  expect(screen.queryByRole('button', { name: '导出 Markdown 与附件' })).not.toBeInTheDocument();
  await userEvent.click(trigger);
  await userEvent.click(screen.getByRole('button', { name: '导出 Markdown 与附件' }));
  const dialog = screen.getByRole('dialog', { name: '导出 Markdown 与附件' });
  expect(dialog).toBeVisible();
  expect(screen.queryByRole('dialog', { name: '账号' })).not.toBeInTheDocument();
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Home page' }));
  await userEvent.click(screen.getByRole('button', { name: '下载 ZIP' }));

  await waitFor(() =>
    expect(download).toHaveBeenCalledWith(
      {
        documentIds: ['doc-1'],
        includeDescendants: false,
      },
      expect.any(AbortSignal),
    ),
  );
  expect(await screen.findByText('已导出 1 个页面')).toHaveAttribute('role', 'status');
  expect(screen.getByLabelText('current editor')).toHaveTextContent('Home');
  await waitFor(() => expect(trigger).toHaveFocus());
});

it('resets the export selection every time the modal opens', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionBoundary session={{ hasSession: async () => true }}>
        <WorkspaceShell editor={<div />} api={documentApi()} exportApi={{ download: vi.fn() }} />
      </SessionBoundary>
    </QueryClientProvider>,
  );
  const trigger = screen.getByRole('button', { name: '账号菜单' });
  await userEvent.click(trigger);
  await userEvent.click(screen.getByRole('button', { name: '导出 Markdown 与附件' }));
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Home page' }));
  expect(screen.getByText('已选择 1 个页面，将导出 1 个页面')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: '取消' }));
  await waitFor(() => expect(trigger).toHaveFocus());

  await userEvent.click(trigger);
  await userEvent.click(screen.getByRole('button', { name: '导出 Markdown 与附件' }));
  expect(await screen.findByRole('checkbox', { name: 'Home page' })).not.toBeChecked();
  expect(screen.getByRole('button', { name: '下载 ZIP' })).toBeDisabled();
});

it('keeps Cmd/Ctrl+K inside a selected export after search has mounted, including while exporting', async () => {
  let exportSignal: AbortSignal | undefined;
  const download = vi.fn((_selection, signal?: AbortSignal) => {
    exportSignal = signal;
    return new Promise<{ filename: string; blob: Blob }>(() => {});
  });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionBoundary session={{ hasSession: async () => true }}>
        <WorkspaceShell editor={<div />} api={documentApi()} exportApi={{ download }} />
      </SessionBoundary>
    </QueryClientProvider>,
  );

  const accountTrigger = screen.getByRole('button', { name: '账号菜单' });
  await user.click(screen.getByRole('button', { name: '搜索页面' }));
  await user.keyboard('{Escape}');
  await user.click(accountTrigger);
  await user.click(screen.getByRole('button', { name: '导出 Markdown 与附件' }));
  const exportDialog = screen.getByRole('dialog', { name: '导出 Markdown 与附件' });
  const pageOption = await screen.findByRole('checkbox', { name: 'Home page' });
  await user.click(pageOption);

  fireEvent.keyDown(screen.getByRole('searchbox', { name: '搜索页面' }), { key: 'k', metaKey: true });
  expect(screen.queryByRole('dialog', { name: '搜索知识库' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('dialog')).toEqual([exportDialog]);
  expect(pageOption).toBeChecked();

  await user.click(screen.getByRole('button', { name: '下载 ZIP' }));
  await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
  fireEvent.keyDown(exportDialog, { key: 'k', ctrlKey: true });
  expect(screen.queryByRole('dialog', { name: '搜索知识库' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('dialog')).toEqual([exportDialog]);
  expect(exportSignal?.aborted).toBe(false);

  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog', { name: '导出 Markdown 与附件' })).not.toBeInTheDocument();
  expect(exportSignal?.aborted).toBe(true);
  await waitFor(() => expect(accountTrigger).toHaveFocus());
});

it.each([false, true])(
  'opens import and trash and restores the visible account trigger (collapsed=%s)',
  async collapsed => {
    const trashApi = { list: vi.fn(async () => []), restore: vi.fn(), trash: vi.fn() };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SessionBoundary session={{ hasSession: async () => true }}>
          <WorkspaceShell editor={<div />} trashApi={trashApi} />
        </SessionBoundary>
      </QueryClientProvider>,
    );
    if (collapsed) await userEvent.click(screen.getByRole('button', { name: '收起页面列表' }));
    const trigger = screen.getByRole('button', { name: '账号菜单' });
    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('button', { name: '导入 Markdown' }));
    expect(screen.getByRole('dialog', { name: '导入 Markdown' })).toBeVisible();
    expect(screen.getByLabelText('选择 Markdown 或 ZIP 文件')).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(trigger).toHaveFocus());

    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('button', { name: '回收站' }));
    expect(await screen.findByRole('dialog', { name: '回收站' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(trigger).toHaveFocus());
  },
);

it('shows a quiet success status after import without replacing the current editor', async () => {
  const importApi: WorkspaceImportApi = {
    preview: async () => ({
      documents: [{ path: 'one.md', title: 'One', parentPath: null, tags: [] }],
      assetCount: 0,
      warnings: [],
    }),
    importWorkspace: async () => ({
      documents: [
        { id: 'one', title: 'One', path: 'one.md' },
        { id: 'two', title: 'Two', path: 'two.md' },
      ],
      warnings: [],
    }),
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionBoundary session={{ hasSession: async () => true }}>
        <WorkspaceShell editor={<div aria-label="current editor">Current document</div>} importApi={importApi} />
      </SessionBoundary>
    </QueryClientProvider>,
  );

  await userEvent.click(screen.getByRole('button', { name: '账号菜单' }));
  await userEvent.click(screen.getByRole('button', { name: '导入 Markdown' }));
  fireEvent.change(screen.getByLabelText('选择 Markdown 或 ZIP 文件'), {
    target: { files: [new File(['# One'], 'one.md', { type: 'text/markdown' })] },
  });
  await userEvent.click(screen.getByRole('button', { name: '预览导入' }));
  await userEvent.click(await screen.findByRole('button', { name: '确认导入' }));

  expect(await screen.findByRole('status')).toHaveTextContent('已导入 2 个页面');
  expect(screen.getByLabelText('current editor')).toHaveTextContent('Current document');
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
    contentSchemaVersion: 2 as const,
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
    moveDocument: async input => ({
      ...snapshot,
      id: snapshot.id,
      workspaceId: snapshot.workspaceId,
      title: snapshot.title,
      parentId: input.targetParentId,
      sortOrder: 'a',
      revision: input.baseRevision + 1,
    }),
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

  if (width === 375) await userEvent.click(screen.getByRole('button', { name: '展开页面列表' }));
  const page = await screen.findByRole('button', { name: 'Server page' });
  expect(page).toHaveAttribute('aria-current', 'page');
  await userEvent.click(page);
  expect(openDocument).toHaveBeenCalledWith('doc-1', undefined);
  if (width === 375) expect(screen.queryByRole('navigation', { name: '页面列表' })).not.toBeInTheDocument();
  else expect(screen.getByRole('navigation', { name: '页面列表' })).toBeVisible();
});

it('opens the workspace search dialog from the real sidebar action', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <WorkspaceShell editor={<div aria-label="正文编辑器" />} />
    </QueryClientProvider>,
  );

  await userEvent.click(screen.getByRole('button', { name: '搜索页面' }));

  expect(screen.getByRole('dialog', { name: '搜索知识库' })).toBeVisible();
  expect(screen.getByRole('combobox', { name: '搜索页面和卡片' })).toHaveFocus();
});

it('opens the real workspace palette with Cmd/Ctrl+K before it has mounted', () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <WorkspaceShell editor={<div aria-label="正文编辑器" />} />
    </QueryClientProvider>,
  );

  expect(screen.queryByRole('dialog', { name: '搜索知识库' })).not.toBeInTheDocument();
  fireEvent.keyDown(window, { key: 'k', metaKey: true });

  expect(screen.getByRole('dialog', { name: '搜索知识库' })).toBeVisible();
  expect(screen.getByRole('combobox', { name: '搜索页面和卡片' })).toHaveFocus();
});

it('restores the real sidebar search trigger after Escape closes the dialog', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <WorkspaceShell editor={<div aria-label="正文编辑器" />} />
    </QueryClientProvider>,
  );
  const trigger = screen.getByRole('button', { name: '搜索页面' });

  await userEvent.click(trigger);
  expect(screen.getByRole('combobox', { name: '搜索页面和卡片' })).toHaveFocus();
  await userEvent.keyboard('{Escape}');

  expect(screen.queryByRole('dialog', { name: '搜索知识库' })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

it('keeps the page tree mounted across directory mode and supports a non-modal floating outline', async () => {
  const user = userEvent.setup();
  const open = vi.fn();
  const content = {
    type: 'doc' as const,
    content: [
      { type: 'heading', attrs: { blockId: 'section-1', level: 2 }, content: [{ type: 'text', text: '阅读章节' }] },
    ],
  };
  render(
    <WorkspaceShell
      currentDocumentId="doc-1"
      documentContent={content}
      onOpenDocument={open}
      editor={
        <div>
          <button>正文中的操作</button>
        </div>
      }
    />,
  );
  const tree = screen.getByRole('tree', { name: '工作区页面' });
  await user.click(screen.getByRole('button', { name: '本文目录' }));
  await user.click(screen.getByRole('button', { name: '阅读章节' }));
  expect(open).toHaveBeenCalledWith('doc-1', 'section-1');
  expect(screen.getByRole('navigation', { name: '本文目录' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: '页面' }));
  expect(screen.getByRole('tree', { name: '工作区页面' })).toBe(tree);
  await user.click(screen.getByRole('button', { name: '收起页面列表' }));
  expect(screen.getByRole('button', { name: '展开页面列表' }).closest('header')).not.toBeNull();
  await user.click(screen.getByRole('button', { name: '展开本文目录' }));
  await user.click(screen.getByRole('button', { name: '正文中的操作' }));
  expect(screen.getByRole('complementary', { name: '悬浮目录' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: '固定目录到左侧' }));
  expect(screen.queryByRole('complementary', { name: '悬浮目录' })).toBeNull();
  expect(screen.getByRole('navigation', { name: '本文目录' })).toBeVisible();
  expect(screen.getByRole('button', { name: '本文目录' })).toHaveAttribute('aria-pressed', 'true');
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
  await userEvent.click(screen.getByRole('button', { name: '展开本文目录' }));
  await userEvent.click(screen.getByRole('button', { name: '移动目录' }));
  await waitFor(() => expect(screen.queryByRole('complementary', { name: '悬浮目录' })).toBeNull());
  expect(open).toHaveBeenCalledWith('doc-1', 'h-1');
});
