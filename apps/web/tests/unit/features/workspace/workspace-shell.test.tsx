import { createEmptyDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, vi } from 'vitest';

import type { DocumentApi } from '../../../../src/features/documents/use-document';
import { WorkspaceShell } from '../../../../src/features/workspace/workspace-shell';

function mockViewport(width: number) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn().mockImplementation((media: string) => ({
      matches: media === '(max-width: 719px)'
        ? width <= 719
        : media === '(min-width: 720px) and (max-width: 1439px)'
          ? width >= 720 && width <= 1439
          : false,
      media,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

beforeEach(() => {
  window.localStorage.clear();
  mockViewport(1440);
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('keeps writing space central while both context panels can collapse', async () => {
  render(<WorkspaceShell editor={<div aria-label="Document editor" />} />);

  expect(screen.getByRole('navigation', { name: 'Pages' })).toBeVisible();
  expect(screen.getByLabelText('Document editor')).toBeVisible();
  expect(screen.getByRole('complementary', { name: 'Page context' })).toBeVisible();

  await userEvent.click(screen.getByRole('button', { name: 'Collapse pages' }));
  await userEvent.click(screen.getByRole('button', { name: 'Collapse page context' }));

  expect(screen.queryByRole('navigation', { name: 'Pages' })).not.toBeInTheDocument();
  expect(screen.queryByRole('complementary', { name: 'Page context' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Document editor')).toBeVisible();
});

it('keeps narrow overlays mutually exclusive and preserves the editor after closure', async () => {
  mockViewport(719);
  const user = userEvent.setup();

  render(<WorkspaceShell editor={<div aria-label="Document editor" />} />);

  expect(screen.queryByRole('navigation', { name: 'Pages' })).not.toBeInTheDocument();
  expect(screen.queryByRole('complementary', { name: 'Page context' })).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Expand pages' }));
  expect(screen.getByRole('navigation', { name: 'Pages' })).toBeVisible();
  expect(screen.queryByRole('complementary', { name: 'Page context' })).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Expand page context' }));
  expect(screen.queryByRole('navigation', { name: 'Pages' })).not.toBeInTheDocument();
  expect(screen.getByRole('complementary', { name: 'Page context' })).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Collapse page context' }));
  expect(screen.queryByRole('complementary', { name: 'Page context' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Document editor')).toBeVisible();
});

it('keeps the medium context overlay closed until explicitly opened', async () => {
  mockViewport(1280);
  const user = userEvent.setup();

  render(<WorkspaceShell editor={<div aria-label="Document editor" />} />);

  expect(screen.queryByRole('complementary', { name: 'Page context' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Expand page context' })).toBeVisible();
  expect(screen.getByLabelText('Save status')).toBeVisible();
  expect(screen.getByLabelText('Document editor')).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Expand page context' }));
  expect(screen.getByRole('complementary', { name: 'Page context' })).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Collapse page context' }));
  expect(screen.queryByRole('complementary', { name: 'Page context' })).not.toBeInTheDocument();
});

it('shows the current document and save status without adding dashboard chrome', () => {
  render(
    <WorkspaceShell
      editor={<div aria-label="Document editor" />}
      documentTitle="Recovered notes"
      saveStatus="offline"
    />,
  );

  expect(screen.getByRole('heading', { name: 'Recovered notes' })).toBeVisible();
  expect(screen.getByLabelText('Save status')).toHaveTextContent('离线');
});

it('uses a multiline title textbox so a long mobile title remains readable', () => {
  const rename = vi.fn();
  const title = '这是一个在手机宽度下仍然需要完整显示的很长页面标题';
  render(
    <WorkspaceShell
      editor={<div aria-label="Document editor" />}
      documentTitle={title}
      onDocumentTitleChange={rename}
    />,
  );

  const titleEditor = screen.getByRole('textbox', { name: '页面标题' });
  expect(titleEditor.tagName).toBe('TEXTAREA');
  expect(titleEditor).toHaveValue(title);
});

it('wires the server page tree through the workspace shell', async () => {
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
    listDocumentTree: async () => [{
      id: snapshot.id,
      workspaceId: snapshot.workspaceId,
      title: snapshot.title,
      parentId: null,
      sortOrder: 'a',
      revision: snapshot.revision,
    }],
    listBacklinks: async () => [],
    moveDocument: async (input) => ({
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
        editor={<div aria-label="Document editor" />}
        api={api}
        workspaceId="workspace-1"
        currentDocumentId="doc-1"
        onOpenDocument={openDocument}
      />
    </QueryClientProvider>,
  );

  const page = await screen.findByRole('button', { name: 'Server page' });
  expect(page).toHaveAttribute('aria-current', 'page');
  await userEvent.click(page);
  expect(openDocument).toHaveBeenCalledWith('doc-1');
});

it('opens the workspace search dialog from the real sidebar action', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <WorkspaceShell editor={<div aria-label="Document editor" />} />
    </QueryClientProvider>,
  );

  await userEvent.click(screen.getByRole('button', { name: 'Search pages' }));

  expect(screen.getByRole('dialog', { name: '搜索知识库' })).toBeVisible();
  expect(screen.getByRole('combobox', { name: '搜索页面' })).toHaveFocus();
});

it('opens the real workspace palette with Cmd/Ctrl+K before it has mounted', () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <WorkspaceShell editor={<div aria-label="Document editor" />} />
    </QueryClientProvider>,
  );

  expect(screen.queryByRole('dialog', { name: '搜索知识库' })).not.toBeInTheDocument();
  fireEvent.keyDown(window, { key: 'k', metaKey: true });

  expect(screen.getByRole('dialog', { name: '搜索知识库' })).toBeVisible();
  expect(screen.getByRole('combobox', { name: '搜索页面' })).toHaveFocus();
});

it('restores the real sidebar search trigger after Escape closes the dialog', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <WorkspaceShell editor={<div aria-label="Document editor" />} />
    </QueryClientProvider>,
  );
  const trigger = screen.getByRole('button', { name: 'Search pages' });

  await userEvent.click(trigger);
  expect(screen.getByRole('combobox', { name: '搜索页面' })).toHaveFocus();
  await userEvent.keyboard('{Escape}');

  expect(screen.queryByRole('dialog', { name: '搜索知识库' })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});
