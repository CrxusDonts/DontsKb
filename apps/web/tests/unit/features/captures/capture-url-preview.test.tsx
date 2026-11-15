import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { Capture, CaptureDetailApi } from '../../../../src/features/captures/capture-api';
import { CaptureUrlPreviewPanel } from '../../../../src/features/captures/detail/capture-url-preview';

const capture = {
  id: 'card',
  sourceUrl: 'https://example.test',
  previewStatus: 'unavailable',
  rawText: '原始输入',
  revision: 7,
  trashedAt: null,
} as Capture;
it('shows only real text metadata and retries explicitly through pending until the server reports ready, without editing material', async () => {
  let ready = false;
  const read = vi.fn(async () =>
    ready
      ? {
          captureId: 'card',
          status: 'ready' as const,
          metadata: { title: '<img src="https://unsafe.test">真实标题', description: '真实说明', siteName: null },
        }
      : { captureId: 'card', status: 'unavailable' as const, errorCode: 'network_error' as const },
  );
  const retry = vi.fn(async () => {
    ready = true;
    return { captureId: 'card', status: 'pending' as const };
  });
  const update = vi.fn();
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const api = { urlPreview: read, retryUrlPreview: retry, update } as unknown as CaptureDetailApi;
  render(
    <QueryClientProvider client={cache}>
      <CaptureUrlPreviewPanel capture={capture} api={api} />
    </QueryClientProvider>,
  );
  await screen.findByText('暂未读取到网页信息');
  fireEvent.click(screen.getByRole('button', { name: '重新读取' }));
  await screen.findByText('正在读取网页信息…');
  await screen.findByText('<img src="https://unsafe.test">真实标题', {}, { timeout: 3000 });
  expect(document.querySelector('img')).toBeNull();
  expect(retry).toHaveBeenCalledOnce();
  expect(update).not.toHaveBeenCalled();
  expect(capture.rawText).toBe('原始输入');
  expect(capture.revision).toBe(7);
});
it('does not fetch a URL preview for source-less or trashed material', async () => {
  const urlPreview = vi.fn();
  const cache = new QueryClient();
  const { container } = render(
    <QueryClientProvider client={cache}>
      <CaptureUrlPreviewPanel
        capture={{ ...capture, sourceUrl: null }}
        api={{ urlPreview } as unknown as CaptureDetailApi}
      />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(urlPreview).not.toHaveBeenCalled());
  expect(container.textContent).toBe('');
});

it('shows a quiet retry when reading pending metadata fails, without emitting an alert', async () => {
  const api = {
    urlPreview: vi.fn().mockRejectedValue(new Error('offline')),
    retryUrlPreview: vi.fn(),
  } as unknown as CaptureDetailApi;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CaptureUrlPreviewPanel capture={{ ...capture, previewStatus: 'pending' }} api={api} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText('暂未读取到网页信息')).toBeVisible();
  expect(screen.getByRole('button', { name: '重新读取' })).toBeEnabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('keeps metadata description without repeating the current card title', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CaptureUrlPreviewPanel
        capture={{
          ...capture,
          displayTitle: '同一个标题',
          previewTitle: '同一个标题',
          previewDescription: '网页摘要',
          previewStatus: 'ready',
        }}
        api={{} as CaptureDetailApi}
      />
    </QueryClientProvider>,
  );
  expect(screen.getByText('网页摘要')).toBeVisible();
  expect(screen.queryByRole('heading', { name: '同一个标题' })).not.toBeInTheDocument();
});
