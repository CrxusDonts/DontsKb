import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createEmptyDocument } from '@dontskb/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';

import type { DocumentApi } from '../features/documents/use-document';
import { DocumentWorkspace } from './app';

Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  value: vi.fn().mockImplementation((media: string) => ({
    matches: false,
    media,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

it('mounts the interactive document editor in the workspace writing slot', async () => {
  const user = userEvent.setup();
  const document = {
    id: 'doc-test',
    title: 'Loaded from API',
    content: createEmptyDocument('block-test'),
    revision: 3,
    updatedAt: '2026-09-05T00:00:00.000Z',
  };
  const api: DocumentApi = {
    getDocument: async () => document,
    updateDocument: async ({ baseRevision }) => ({ revision: baseRevision + 1 }),
    createDocument: async ({ title, content }) => ({ ...document, id: 'copy-test', title, content, revision: 1 }),
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <DocumentWorkspace documentId="doc-test" api={api} />
    </QueryClientProvider>,
  );

  expect(await screen.findByRole('textbox', { name: '页面标题' })).toHaveValue('Loaded from API');
  const editor = await screen.findByRole('textbox', { name: 'Document editor' });
  await user.click(editor);
  await user.keyboard('/');

  expect(screen.getByRole('listbox', { name: 'Insert block' })).toBeVisible();
});
