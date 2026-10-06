import { createEmptyDocument } from '@dontskb/editor';
import { fireEvent, render, screen } from '@testing-library/react';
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
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: matchMediaStub(() => false) });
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
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: matchMediaStub(() => false) });
  render(<WorkspaceShell editor={<div contentEditable role="textbox" aria-label="正文编辑器" />} />);
  const search = screen.getByRole('button', { name: '搜索页面' });
  search.focus();
  fireEvent.keyDown(window, { key: 'F6', isComposing: true });
  expect(search).toHaveFocus();
  fireEvent.keyDown(window, { key: 'F6' });
  expect(screen.getByRole('textbox', { name: '正文编辑器' })).toHaveFocus();
  fireEvent.keyDown(window, { key: 'F6', shiftKey: true });
  expect(search).toHaveFocus();
});
