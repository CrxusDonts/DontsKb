import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { documentUndoQueryKey, publishDocumentUndo } from '../../../../src/features/trash/document-undo';
import { DocumentUndoNotice } from '../../../../src/features/trash/document-undo-notice';
import type { TrashApi } from '../../../../src/features/trash/trash-api';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const api: TrashApi = { list: vi.fn(), trash: vi.fn(), restore: vi.fn(async () => ({ revision: 51 })) };
  publishDocumentUndo(client, { documentId: 'parent', workspaceId: 'workspace', title: '父页面', revision: 41 });
  const view = () => (
    <QueryClientProvider client={client}>
      <DocumentUndoNotice api={api} />
    </QueryClientProvider>
  );
  return { client, api, view };
}
it('survives navigation remounts and restores with the exact receipt revision without stealing focus', async () => {
  const { client, api, view } = setup();
  const first = render(view());
  first.unmount();
  const input = document.createElement('input');
  document.body.append(input);
  input.focus();
  render(view());
  expect(input).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: '撤销' }));
  await waitFor(() => expect(api.restore).toHaveBeenCalledWith('parent', 41));
  await waitFor(() => expect(client.getQueryData(documentUndoQueryKey)).toBeNull());
  input.remove();
});
it('keeps a failed undo visible beyond its time window and retries the same revision', async () => {
  const { api, view } = setup();
  vi.mocked(api.restore).mockRejectedValueOnce(new Error('网络不可用，页面仍在回收站。'));
  const rendered = render(view());
  fireEvent.click(screen.getByRole('button', { name: '撤销' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('页面仍在回收站');
  rendered.unmount();
  render(view());
  expect(screen.getByRole('alert')).toHaveTextContent('页面仍在回收站');
  vi.useFakeTimers();
  await act(async () => vi.advanceTimersByTime(8000));
  expect(screen.getByRole('button', { name: '重试撤销' })).toBeVisible();
  vi.useRealTimers();
  fireEvent.click(screen.getByRole('button', { name: '重试撤销' }));
  await waitFor(() => expect(api.restore).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.restore).mock.calls).toEqual([
    ['parent', 41],
    ['parent', 41],
  ]);
});
it('expires an untouched undo after seven seconds', async () => {
  vi.useFakeTimers();
  const { client, view } = setup();
  render(view());
  expect(screen.getByRole('button', { name: '撤销' })).toBeVisible();
  await act(async () => vi.advanceTimersByTime(7000));
  expect(client.getQueryData(documentUndoQueryKey)).toBeNull();
});
