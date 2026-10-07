import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  CaptureEnrichmentPanel,
  type CaptureEnrichment,
  type CaptureEnrichmentApi,
} from '../../../../src/features/captures/capture-enrichment';
const ready: CaptureEnrichment = {
  status: 'ready',
  title: 'AI 标题',
  summary: '摘要',
  errorCode: null,
  updatedAt: '2026-10-07T00:00:00Z',
  body: {
    text: '<script>这只是原文</script>',
    url: 'https://example.com/article',
    provider: 'tavily',
    fetchedAt: '2026-10-07T00:00:00Z',
    truncated: true,
  },
  result: {
    title: 'AI 标题',
    summary: '根据保留内容生成的摘要',
    suggestions: ['与主题笔记关联'],
    limitations: '正文已截断',
  },
};
function setup(initial: CaptureEnrichment | null) {
  let value = initial;
  const api: CaptureEnrichmentApi = { get: vi.fn(async () => value), retry: vi.fn(async () => ready) };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CaptureEnrichmentPanel id="card-1" api={api} />
    </QueryClientProvider>,
  );
  return {
    api,
    client,
    update: async (next: CaptureEnrichment) => {
      value = next;
      await act(async () => {
        await client.invalidateQueries({ queryKey: ['captures', 'enrichment', 'card-1'] });
      });
    },
  };
}
it('shows extracted material and AI results separately, truthfully marks truncation and renders plain text', async () => {
  setup(ready);
  expect(await screen.findByText('AI 摘要已就绪')).toBeVisible();
  expect(screen.getByText('与主题笔记关联')).toBeVisible();
  fireEvent.click(screen.getByText('网页正文 · 已截断'));
  expect(screen.getByText('<script>这只是原文</script>')).toBeVisible();
  expect(screen.getByRole('link', { name: '查看来源网页' })).toHaveAttribute('href', 'https://example.com/article');
  expect(screen.getByText(/保留前 40,000 字符/)).toBeVisible();
  expect(screen.queryByRole('button', { name: '重试 AI 处理' })).not.toBeInTheDocument();
});
it('updates AI results independently while background work finishes', async () => {
  const f = setup({ ...ready, status: 'summarizing', body: null, result: null });
  expect(await screen.findByText('正在生成摘要')).toBeVisible();
  await f.update(ready);
  expect(await screen.findByText('根据保留内容生成的摘要')).toBeVisible();
});
it('keeps the same retry operation after an unconfirmed outcome and retains extracted material', async () => {
  const f = setup({ ...ready, status: 'unavailable', result: null, errorCode: 'agent_failed' });
  f.api.retry = vi.fn().mockRejectedValueOnce(new Error('尚未确认')).mockResolvedValue(ready);
  const button = await screen.findByRole('button', { name: '重试 AI 处理' });
  fireEvent.click(button);
  expect(await screen.findByText('尚未确认')).toBeVisible();
  fireEvent.click(button);
  await waitFor(() => expect(f.api.retry).toHaveBeenCalledTimes(2));
  expect(vi.mocked(f.api.retry).mock.calls[0]![1]).toBe(vi.mocked(f.api.retry).mock.calls[1]![1]);
  expect(screen.getByLabelText('提取的网页正文')).toBeInTheDocument();
});

it('refreshes the parent detail after retry so an idle card can begin polling', async () => {
  const f = setup({ ...ready, status: 'unavailable', result: null, errorCode: 'interrupted' });
  const invalidation = vi.spyOn(f.client, 'invalidateQueries');
  fireEvent.click(await screen.findByRole('button', { name: '重试 AI 处理' }));
  await waitFor(() => expect(invalidation).toHaveBeenCalledWith({ queryKey: ['captures', 'detail', 'card-1'] }));
});
