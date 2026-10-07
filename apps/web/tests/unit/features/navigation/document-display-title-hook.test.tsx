import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { queryKeys } from '../../../../src/app/query-keys';
import { useDocumentDisplayTitle } from '../../../../src/features/navigation/document-display-title';

it('schedules cache notifications created during another component render and updates cached previews', async () => {
  const client = new QueryClient();
  const errors = vi.spyOn(console, 'error');
  const queryFn = vi.fn();
  function ConnectedPageTree() {
    const title = useDocumentDisplayTitle();
    return <span>{title('page', '未命名页面', '冷预览。', 'workspace')}</span>;
  }
  function DocumentPageEntry() {
    useQuery({ queryKey: queryKeys.documents.detail('page'), queryFn, enabled: false });
    return null;
  }
  const view = (entry: boolean) => (
    <QueryClientProvider client={client}>
      <ConnectedPageTree />
      {entry && <DocumentPageEntry />}
    </QueryClientProvider>
  );
  try {
    const mounted = render(view(false));
    mounted.rerender(view(true));
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 10));
    });
    expect(errors.mock.calls.flat().join(' ')).not.toContain('Cannot update a component');
    act(() =>
      client.setQueryData(queryKeys.documents.detail('page'), {
        workspaceId: 'workspace',
        content: { type: 'doc', content: [{ type: 'paragraph', text: '缓存正文。' }] },
      }),
    );
    await screen.findByText('缓存正文。');
    act(() =>
      client.setQueryData(queryKeys.documents.detail('page'), {
        workspaceId: 'other',
        content: { type: 'doc', content: [{ type: 'paragraph', text: '其他工作区。' }] },
      }),
    );
    await screen.findByText('冷预览。');
    act(() =>
      client.setQueryData(queryKeys.documents.detail('page'), {
        workspaceId: 'workspace',
        content: { type: 'doc', content: [{ type: 'paragraph', text: '缓存恢复。' }] },
      }),
    );
    await screen.findByText('缓存恢复。');
    act(() => client.removeQueries({ queryKey: queryKeys.documents.detail('page') }));
    await waitFor(() => expect(screen.getByText('冷预览。')).toBeTruthy());
    expect(queryFn).not.toHaveBeenCalled();
    mounted.unmount();
  } finally {
    errors.mockRestore();
    client.clear();
  }
});
