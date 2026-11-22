import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Editor } from '@tiptap/react';
import { useContext, useEffect } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { PublishAction } from '../../../../src/features/blog/publish-dialog';
import type { DocumentApi } from '../../../../src/features/documents/use-document';
import { EditorToolbarHost } from '../../../../src/features/editor/toolbars/format-toolbar';
import { CurrentDocumentTrashAction } from '../../../../src/features/trash/current-document-trash-action';
import { WorkspaceShell } from '../../../../src/features/workspace/workspace-shell';
import { getPlatform } from '../../../../src/platform/runtime';
import { clearNotifications, NotificationViewport } from '../../../../src/ui/notifications';
import { matchMediaStub } from '../../../support/match-media';

vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<object>()),
  useBlocker: () => undefined,
  useRouter: () => ({ navigate }),
}));

const navigate = vi.fn();
const tree = [
  { id: 'parent', title: '父页面', parentId: null, sortOrder: 'a' },
  { id: 'current', title: '当前页', parentId: 'parent', sortOrder: 'a', revision: 4 },
  { id: 'child', title: '子页面', parentId: 'current', sortOrder: 'a' },
  { id: 'other', title: '其他页面', parentId: null, sortOrder: 'b' },
];
const openFind = vi.fn();
const undo = vi.fn();
const redo = vi.fn();
let composing = false;
const bindingEditor = {
  can: () => ({ undo: () => true, redo: () => false }),
  chain: () => ({ focus: () => ({ undo: () => ({ run: undo }), redo: () => ({ run: redo }) }) }),
} as unknown as Editor;
function BindingProbe() {
  const host = useContext(EditorToolbarHost);
  useEffect(() => {
    host?.({ editor: bindingEditor, openFind, isComposing: () => composing });
    return () => host?.(null);
  }, [host]);
  return <div>正文</div>;
}
function fixture(width = 1280, loading = false) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: matchMediaStub(media =>
      media === '(min-width: 768px)' ? width >= 768 : media === '(min-width: 1180px)' ? width >= 1180 : false,
    ),
  });
  const move = vi.fn(async () => tree);
  const api = { listDocumentTree: vi.fn(async () => tree), moveDocument: move } as unknown as DocumentApi;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WorkspaceShell
        currentDocumentId="current"
        documentTitle="当前页"
        documentLoading={loading}
        api={api}
        onMoveDocument={move}
        editor={<BindingProbe />}
        history={<p>版本记录</p>}
        currentPageAction={
          <>
            <PublishAction
              documentId="current"
              title="当前页"
              content={{ type: 'doc', content: [] }}
              beforePublish={async () => 4}
            />
            <CurrentDocumentTrashAction inline title="当前页" beforeTrash={async () => {}} trash={async () => {}} />
          </>
        }
      />
      <NotificationViewport />
    </QueryClientProvider>,
  );
  return { move };
}
const user = userEvent.setup();
async function openMore() {
  await user.click(screen.getByRole('button', { name: '更多页面操作' }));
  const menu = within(await screen.findByRole('dialog', { name: '更多页面操作' }));
  await menu.findByRole('button', { name: '历史版本' });
  return menu;
}
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value() {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value() {
      this.removeAttribute('open');
    },
  });
  localStorage.clear();
  clearNotifications();
  composing = false;
  navigate.mockClear();
  openFind.mockClear();
  undo.mockClear();
  redo.mockClear();
});
it('opens history in details and navigates to the shortcut settings category', async () => {
  fixture();
  await userEvent.click((await openMore()).getByRole('button', { name: '历史版本' }));
  expect(await screen.findByRole('tab', { name: '历史' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('版本记录')).toBeVisible();
  await userEvent.click((await openMore()).getByRole('button', { name: '键盘快捷键' }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ href: '/settings?section=shortcuts&returnTo=%2F' }));
});
it('opens export with only the current page selected', async () => {
  fixture();
  await userEvent.click((await openMore()).getByRole('button', { name: '导出此页' }));
  const dialog = within(await screen.findByRole('dialog', { name: '导出 Markdown 与附件' }));
  expect(await dialog.findByRole('checkbox', { name: '父页面 / 当前页' })).toBeChecked();
  expect(dialog.getByRole('checkbox', { name: '父页面' })).not.toBeChecked();
  expect(dialog.getByRole('checkbox', { name: '父页面 / 当前页 / 子页面' })).not.toBeChecked();
  expect(dialog.getByRole('searchbox', { name: '搜索页面' })).toHaveFocus();
  await userEvent.click(dialog.getByRole('button', { name: '取消' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '更多页面操作' })).toHaveFocus());
});
it('shares tree move constraints and calls the existing coordinated move API', async () => {
  const { move } = fixture();
  await userEvent.click((await openMore()).getByRole('button', { name: '移动到…' }));
  const menu = within(screen.getByRole('dialog', { name: '更多页面操作' }));
  expect(menu.queryByRole('button', { name: '移动到：当前页' })).not.toBeInTheDocument();
  expect(menu.queryByRole('button', { name: '移动到：子页面' })).not.toBeInTheDocument();
  expect(menu.getByRole('button', { name: '移动到：父页面' })).toBeDisabled();
  await userEvent.click(menu.getByRole('button', { name: '工作区顶层' }));
  await waitFor(() =>
    expect(move).toHaveBeenCalledWith({
      documentId: 'current',
      baseRevision: 4,
      targetParentId: null,
      beforeDocumentId: null,
    }),
  );
});
it('copies the same public page URL as the tree and reports success and failure', async () => {
  const copy = vi.spyOn(navigator.clipboard, 'writeText');
  fixture();
  await user.click((await openMore()).getByRole('button', { name: '复制页面链接' }));
  expect(copy).toHaveBeenCalledWith(new URL('/documents/current', getPlatform().apiOrigin).href);
  expect(await screen.findByText('页面链接已复制')).toBeVisible();
  copy.mockRejectedValueOnce(new Error('denied'));
  await user.click((await openMore()).getByRole('button', { name: '复制页面链接' }));
  expect(await screen.findByText('无法复制链接，请检查浏览器剪贴板权限')).toBeVisible();
});
it.each([375, 1280])('opens find and exposes touch undo/redo only below 768px (%i)', async width => {
  fixture(width);
  const menu = await openMore();
  if (width === 375) {
    expect(menu.getByRole('button', { name: '撤销' })).toBeEnabled();
    expect(menu.getByRole('button', { name: '重做' })).toBeDisabled();
    await userEvent.click(menu.getByRole('button', { name: '撤销' }));
    expect(undo).toHaveBeenCalled();
    await openMore();
  } else {
    expect(menu.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();
    expect(menu.queryByRole('button', { name: '重做' })).not.toBeInTheDocument();
  }
  await userEvent.click(screen.getByRole('button', { name: /查找与替换/ }));
  expect(openFind).toHaveBeenCalledOnce();
});
it('gives publish and trash the same menu item geometry and keeps trash last', async () => {
  fixture();
  const menu = await openMore();
  const publish = menu.getByRole('button', { name: '发布到博客' });
  const history = menu.getByRole('button', { name: '历史版本' });
  const trash = menu.getByRole('button', { name: '移入回收站' });
  for (const item of [publish, history, trash]) {
    expect(item).toHaveClass('h-8', 'rounded-kb-menu-item', 'justify-start', 'text-[13px]');
  }
  expect(publish).not.toHaveClass('border-subtle');
  expect(trash).toHaveClass('text-kb-danger');
  const buttons = menu.getAllByRole('button');
  expect(buttons.indexOf(publish)).toBeLessThan(buttons.indexOf(history));
  expect(buttons.at(-1)).toBe(trash);
});
it('ignores composing menu shortcuts and disables more during loading', async () => {
  fixture();
  await openMore();
  composing = true;
  fireEvent.click(screen.getByRole('button', { name: /查找与替换/ }));
  expect(openFind).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole('dialog', { name: '更多页面操作' }), { key: 'Escape', keyCode: 229 });
  expect(screen.getByRole('dialog', { name: '更多页面操作' })).toBeVisible();
});
it('disables more while the document loads', () => {
  fixture(1280, true);
  expect(screen.getByRole('button', { name: '更多页面操作' })).toBeDisabled();
});

it('does not open more during an editor composition', async () => {
  fixture();
  composing = true;
  await userEvent.click(screen.getByRole('button', { name: '更多页面操作' }));
  expect(screen.queryByRole('dialog', { name: '更多页面操作' })).not.toBeInTheDocument();
});

it.each(['trash', 'shortcuts'] as const)(
  'routes the account %s utility through departure protection',
  async section => {
    fixture();
    navigate.mockClear();
    await userEvent.click(screen.getByRole('button', { name: '账户与设置' }));
    await userEvent.click(screen.getByRole('menuitem', { name: section === 'trash' ? '回收站' : /键盘快捷键/ }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ href: `/settings?section=${section}&returnTo=%2F` }));
  },
);

it('routes Mod+/ to shortcuts but ignores composition and an open modal', async () => {
  fixture();
  navigate.mockClear();
  fireEvent.keyDown(window, { key: '/', ctrlKey: true, isComposing: true });
  fireEvent.keyDown(window, { key: '/', ctrlKey: true, keyCode: 229 });
  expect(navigate).not.toHaveBeenCalled();
  await userEvent.click((await openMore()).getByRole('button', { name: '导出此页' }));
  await screen.findByRole('dialog', { name: '导出 Markdown 与附件' });
  fireEvent.keyDown(window, { key: '/', ctrlKey: true });
  expect(navigate).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.keyDown(window, { key: '/', ctrlKey: true });
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ href: '/settings?section=shortcuts&returnTo=%2F' }));
});

it('runs the shortcuts command after closing the command palette', async () => {
  fixture();
  navigate.mockClear();
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  const palette = await screen.findByRole('dialog', { name: '命令面板' });
  await userEvent.type(within(palette).getByRole('combobox'), '键盘快捷键');
  await userEvent.click(await screen.findByRole('option', { name: /键盘快捷键/ }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ href: '/settings?section=shortcuts&returnTo=%2F' }));
});
