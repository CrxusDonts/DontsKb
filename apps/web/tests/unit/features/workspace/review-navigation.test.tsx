import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createEmptyDocument } from '@dontskb/editor';
import { fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { DocumentBreadcrumbs } from '../../../../src/features/workspace/document-breadcrumbs';
import { WorkspaceShell } from '../../../../src/features/workspace/workspace-shell';
import { matchMediaStub } from '../../../support/match-media';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});
it('omits root breadcrumbs rather than repeating the current title', () => {
  render(<DocumentBreadcrumbs title="工作区" />);
  expect(screen.queryByRole('navigation', { name: '当前位置' })).not.toBeInTheDocument();
});
it('focuses a fresh unnamed title once and Enter moves to the body', () => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: matchMediaStub(query => query === '(min-width: 768px)' || query === '(min-width: 1180px)'),
  });
  const body = <div contentEditable role="textbox" aria-label="正文编辑器" />;
  const props = {
    editor: body,
    currentDocumentId: 'fresh',
    documentRevision: 1,
    documentTitle: '未命名页面',
    viewMode: 'edit' as const,
    onDocumentTitleChange: vi.fn(),
    documentContent: createEmptyDocument('first'),
  };
  const view = render(<WorkspaceShell {...props} />);
  expect(screen.getByRole('textbox', { name: '页面标题' })).toHaveFocus();
  fireEvent.keyDown(screen.getByRole('textbox', { name: '页面标题' }), { key: 'Enter' });
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveFocus();
  view.rerender(<WorkspaceShell {...props} saveStatus="saving" />);
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveFocus();
});
it('cycles visible workspace regions with F6 without stealing composing input', () => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: matchMediaStub(query => query === '(min-width: 768px)' || query === '(min-width: 1180px)'),
  });
  render(<WorkspaceShell editor={<div contentEditable role="textbox" aria-label="正文编辑器" />} />);
  const search = screen.getByRole('button', { name: '搜索或执行命令' });
  search.focus();
  fireEvent.keyDown(window, { key: 'F6', isComposing: true });
  expect(search).toHaveFocus();
  fireEvent.keyDown(window, { key: 'F6' });
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveFocus();
  fireEvent.keyDown(window, { key: 'F6', shiftKey: true });
  expect(search).toHaveFocus();
});

it('keeps title preedit in the input and publishes only the committed candidate', () => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: matchMediaStub(query => query === '(min-width: 768px)' || query === '(min-width: 1180px)'),
  });
  const rename = vi.fn();
  const props = {
    editor: <div contentEditable role="textbox" aria-label="正文编辑器" />,
    currentDocumentId: 'fresh',
    documentTitle: '未命名页面',
    viewMode: 'edit' as const,
    onDocumentTitleChange: rename,
  };
  const view = render(<WorkspaceShell {...props} />);
  const title = screen.getByRole('textbox', { name: '页面标题' });
  title.focus();
  fireEvent.compositionStart(title);
  fireEvent.change(title, { target: { value: 'ce' } });
  fireEvent.change(title, { target: { value: "ce'shi" } });
  expect(rename).not.toHaveBeenCalled();
  view.rerender(<WorkspaceShell {...props} saveStatus="saving" />);
  expect(title).toHaveValue("ce'shi");
  expect(title).toHaveFocus();
  fireEvent.keyDown(title, { key: 'Enter', isComposing: true });
  expect(title).toHaveFocus();
  fireEvent.change(title, { target: { value: '测试' } });
  fireEvent.compositionEnd(title, { data: '测试' });
  expect(rename).toHaveBeenCalledTimes(1);
  expect(rename).toHaveBeenLastCalledWith('测试');
  fireEvent.input(title, { inputType: 'insertFromComposition', isComposing: false });
  expect(rename).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(title, { key: 'Enter' });
  expect(title).toHaveFocus();
});

it('reuses the title input safely when the document is replaced during composition', () => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: matchMediaStub(query => query === '(min-width: 768px)' || query === '(min-width: 1180px)'),
  });
  const rename = vi.fn();
  const props = {
    editor: <div contentEditable role="textbox" aria-label="正文编辑器" />,
    currentDocumentId: 'first',
    documentTitle: '原页面',
    viewMode: 'edit' as const,
    onDocumentTitleChange: rename,
  };
  const view = render(<WorkspaceShell {...props} />);
  const title = screen.getByRole('textbox', { name: '页面标题' });
  fireEvent.compositionStart(title);
  fireEvent.change(title, { target: { value: '原页面ce' } });
  view.rerender(<WorkspaceShell {...props} currentDocumentId="second" documentTitle="目标页面" />);
  expect(screen.getByRole('textbox', { name: '页面标题' })).toBe(title);
  expect(title).toHaveValue('目标页面');
  expect(rename).not.toHaveBeenCalled();
  fireEvent.change(title, { target: { value: '编辑目标页面' } });
  expect(rename).toHaveBeenLastCalledWith('编辑目标页面');
});
function render(ui: Parameters<typeof rtlRender>[0]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return rtlRender(ui, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}

it('focuses the reading canvas when F6 enters a noneditable document body', () => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: matchMediaStub(query => query.startsWith('(min-width:')),
  });
  render(<WorkspaceShell editor={<div contentEditable={false} role="textbox" aria-label="正文编辑器" />} />);
  screen.getByRole('button', { name: '搜索或执行命令' }).focus();
  fireEvent.keyDown(window, { key: 'F6' });
  expect(screen.getByRole('article')).toHaveFocus();
});
