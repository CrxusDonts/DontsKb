import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import * as importApi from '../../../../src/features/imports/import-api';
import { DataSettings } from '../../../../src/features/settings/data-settings';
import { WorkspaceAppFrame } from '../../../../src/features/workspace/workspace-app-frame';
import { clearNotifications, NotificationViewport } from '../../../../src/ui/notifications';

vi.mock('../../../../src/features/documents/use-document', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../src/features/documents/use-document')>()),
  useDocumentApi: () => ({
    listDocumentTree: async () => [
      {
        id: 'export-page',
        title: '导出测试页面',
        parentId: null,
        workspaceId: 'workspace',
        sortOrder: 'a',
        revision: 1,
      },
    ],
  }),
}));
vi.mock('../../../../src/features/exports/export-api', () => ({
  createWorkspaceExportApi: () => ({ download: async () => ({ filename: 'test.zip', blob: new Blob(['archive']) }) }),
}));
vi.mock('../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('../../../../src/features/auth/use-account-profile', () => ({
  useAccountProfile: () => ({ data: { username: 'owner' } }),
}));
afterEach(() => {
  clearNotifications();
  vi.restoreAllMocks();
});
function show(ui: React.ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {ui}
    </QueryClientProvider>,
  );
}
it('opens the import and existing export dialogs from data groups', async () => {
  show(<DataSettings />);
  await userEvent.click(screen.getByRole('button', { name: '导入…' }));
  expect(screen.getByRole('dialog', { name: '导入 Markdown 与 HTML' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: '取消' }));
  await userEvent.click(screen.getByRole('button', { name: '导出…' }));
  expect(screen.getByRole('dialog', { name: /导出/ })).toBeVisible();
});
it.each(['回收站', '键盘快捷键'])(
  'navigates account utility %s to settings with the current return path',
  async label => {
    window.history.replaceState({}, '', '/agent?conversation=test');
    const navigate = vi.fn();
    show(
      <WorkspaceAppFrame active="agent" onNavigate={navigate}>
        <p>内容</p>
      </WorkspaceAppFrame>,
    );
    await userEvent.click(screen.getByRole('button', { name: '账户与设置' }));
    await userEvent.click(screen.getByRole('menuitem', { name: new RegExp(label) }));
    expect(navigate).toHaveBeenCalledWith(
      `/settings?section=${label === '回收站' ? 'trash' : 'shortcuts'}&returnTo=%2Fagent`,
    );
    expect(screen.queryByRole('dialog', { name: /回收站|快捷键/ })).not.toBeInTheDocument();
  },
);
it('preserves settings returnTo and ignores shortcut help during IME composition', () => {
  window.history.replaceState({}, '', '/settings?section=data&returnTo=%2Fagent');
  const navigate = vi.fn();
  show(
    <WorkspaceAppFrame active="settings" onNavigate={navigate}>
      <p>内容</p>
    </WorkspaceAppFrame>,
  );
  fireEvent.keyDown(window, { key: '/', ctrlKey: true, isComposing: true });
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.keyDown(window, { key: '/', ctrlKey: true });
  expect(navigate).toHaveBeenCalledWith('/settings?section=shortcuts&returnTo=%2Fagent');
});

it('shows the exported page count through notifications after download', async () => {
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:test') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  show(
    <>
      <NotificationViewport />
      <DataSettings />
    </>,
  );
  await userEvent.click(screen.getByRole('button', { name: '导出…' }));
  await userEvent.click(await screen.findByRole('checkbox', { name: /导出测试页面/ }));
  await userEvent.click(screen.getByRole('button', { name: '下载 ZIP' }));
  expect(await screen.findByText('已导出 1 个页面')).toBeVisible();
});

it('keeps an open import session when shortcut help is requested behind its modal', async () => {
  window.history.replaceState({}, '', '/settings?section=data');
  let complete!: (value: { documents: []; warnings: [] }) => void;
  vi.spyOn(importApi, 'createWorkspaceImportApi').mockReturnValue({
    preview: async () => ({ documents: [], assetCount: 0, warnings: [] }),
    importWorkspace: () =>
      new Promise(resolve => {
        complete = resolve;
      }),
  });
  const navigate = vi.fn();
  show(
    <WorkspaceAppFrame active="settings" onNavigate={navigate}>
      <DataSettings />
    </WorkspaceAppFrame>,
  );
  await userEvent.click(screen.getByRole('button', { name: '导入…' }));
  fireEvent.change(screen.getByLabelText('选择 Markdown 或 ZIP 文件'), {
    target: { files: [new File(['# Draft'], 'selected.md')] },
  });
  fireEvent.keyDown(window, { key: '/', metaKey: true });
  expect(navigate).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog', { name: '导入 Markdown 与 HTML' })).toBeVisible();
  expect(screen.getByText('selected.md')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: '预览导入' }));
  await userEvent.click(await screen.findByRole('button', { name: '确认导入' }));
  expect(screen.getByRole('button', { name: '取消' })).toBeDisabled();
  fireEvent.keyDown(window, { key: '/', ctrlKey: true });
  expect(navigate).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog', { name: '导入 Markdown 与 HTML' })).toBeVisible();
  await act(async () => {
    complete({ documents: [], warnings: [] });
  });
});

it('does not bypass an existing native confirmation with shortcut navigation', () => {
  const navigate = vi.fn();
  show(
    <WorkspaceAppFrame active="settings" onNavigate={navigate}>
      <dialog open>确认操作</dialog>
    </WorkspaceAppFrame>,
  );
  fireEvent.keyDown(window, { key: '/', ctrlKey: true });
  expect(navigate).not.toHaveBeenCalled();
});
