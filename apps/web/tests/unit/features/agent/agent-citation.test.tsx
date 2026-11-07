import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AgentCitation, parseBlockCitation } from '../../../../src/features/agent/agent-citation';
const api = vi.hoisted(() => ({ GET: vi.fn() }));
vi.mock('../../../../src/app/providers', () => ({ useApiClient: () => api, useBackendClient: () => api }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    params,
    search,
  }: {
    children: React.ReactNode;
    params: { documentId: string };
    search: { block: string };
  }) => <a href={`/documents/${params.documentId}?block=${search.block}`}>{children}</a>,
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const source = {
  citationId: 'citation',
  documentId: 'doc',
  title: '设计说明',
  blockId: 'source',
  revision: 3,
  excerpt: '本地草稿先持久化，再提交服务器。',
};
it('checks the current revision on expansion while retaining the frozen quote and block target', async () => {
  api.GET.mockResolvedValue({ data: { revision: 4 } });
  const view = render(<AgentCitation source={source} />);
  expect(api.GET).not.toHaveBeenCalled();
  const details = view.container.querySelector('details')!;
  details.open = true;
  fireEvent(details, new Event('toggle'));
  await screen.findByText('文章已更新，以下片段来自回答时的版本。');
  expect(screen.getByRole('link').getAttribute('href')).toBe('/documents/doc?block=source');
  expect(screen.getByText(source.excerpt)).toBeTruthy();
  api.GET.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(screen.getByRole('button', { name: '重新核对版本' }));
  await screen.findByText('暂时无法核对来源版本，可稍后重试。');
  api.GET.mockResolvedValue({ data: { revision: 3 } });
  fireEvent.click(screen.getByRole('button', { name: '重新核对版本' }));
  await screen.findByText('与当前文章版本一致');
  view.unmount();
  expect(api.GET.mock.calls.at(-1)?.[1].signal.aborted).toBe(true);
});
it('keeps unavailable sources distinct from a verified source', async () => {
  api.GET.mockResolvedValue({ error: { status: 404 } });
  const view = render(<AgentCitation source={source} />);
  const details = view.container.querySelector('details')!;
  details.open = true;
  fireEvent(details, new Event('toggle'));
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('不可访问'));
  expect(parseBlockCitation({ ...source, revision: 0 })).toBeNull();
  expect(parseBlockCitation({ ...source, excerpt: 'x'.repeat(601) })).toBeNull();
  expect(parseBlockCitation(source)).toEqual(source);
});
