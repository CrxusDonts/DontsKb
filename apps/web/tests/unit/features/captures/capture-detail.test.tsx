import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { type CaptureDetailApi, CaptureRevisionConflictError } from '../../../../src/features/captures/capture-api';
import { CaptureDetail } from '../../../../src/features/captures/capture-detail';
import { captureFixture } from './capture-fixture';

function setup(overrides: Partial<CaptureDetailApi> = {}) {
  const capture = captureFixture();
  const api: CaptureDetailApi = {
    get: vi.fn().mockResolvedValue(capture),
    update: vi.fn().mockResolvedValue({
      captureId: capture.id,
      revision: 2,
      previewStatus: 'ready',
      duplicateUrl: false,
      webPath: '/captures/capture-1',
    }),
    trash: vi.fn().mockResolvedValue({
      captureId: capture.id,
      revision: 2,
      previewStatus: 'ready',
      duplicateUrl: false,
      webPath: '/captures/capture-1',
    }),
    restore: vi.fn().mockResolvedValue({
      captureId: capture.id,
      revision: 3,
      previewStatus: 'ready',
      duplicateUrl: false,
      webPath: '/captures/capture-1',
    }),
    ...overrides,
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CaptureDetail id={capture.id} api={api} onBack={vi.fn()} />
    </QueryClientProvider>,
  );
  return { api, client };
}
it('shows immutable source and preview separately, focuses h1 and submits only user fields with baseRevision', async () => {
  const { api } = setup();
  expect(await screen.findByRole('heading', { level: 1, name: '站点标题' })).toHaveFocus();
  expect(screen.getByLabelText('原始输入')).toHaveTextContent('https://example.com/article');
  expect(screen.getByLabelText('链接预览')).toHaveTextContent('文章摘要');
  fireEvent.change(screen.getByLabelText('我的标题'), { target: { value: '我的理解' } });
  fireEvent.change(screen.getByLabelText('我的备注'), { target: { value: '保留想法' } });
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  await waitFor(() =>
    expect(api.update).toHaveBeenCalledWith('capture-1', { baseRevision: 1, userTitle: '我的理解', note: '保留想法' }),
  );
});
it('keeps local input on conflicts and reloads only by explicit action', async () => {
  const get = vi
    .fn()
    .mockResolvedValueOnce(captureFixture())
    .mockResolvedValue(captureFixture({ revision: 3, note: '远端内容' }));
  setup({ get, update: vi.fn().mockRejectedValue(new CaptureRevisionConflictError()) });
  await screen.findByLabelText('我的备注');
  fireEvent.change(screen.getByLabelText('我的备注'), { target: { value: '本地新增' } });
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  expect(await screen.findByText('卡片已在其他位置更新')).toBeVisible();
  expect(screen.getByLabelText('我的备注')).toHaveValue('本地新增');
  expect(screen.getByRole('button', { name: '复制本地内容' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: '重新载入服务器版本' }));
  await waitFor(() => expect(screen.getByLabelText('我的备注')).toHaveValue('远端内容'));
});

it('hides a trashed card optimistically, restores its original position on failure without losing newer arrivals', async () => {
  let reject!: (error: Error) => void;
  const { client, api } = setup({
    trash: vi.fn().mockImplementation(
      () =>
        new Promise((_resolve, no) => {
          reject = no;
        }),
    ),
  });
  const { captureKeys } = await import('../../../../src/features/captures/capture-api');
  const key = captureKeys.list({});
  const first = captureFixture({ id: 'first' }),
    last = captureFixture({ id: 'last' }),
    target = captureFixture();
  client.setQueryData(key, { pages: [{ items: [first, target, last], nextCursor: null }], pageParams: [undefined] });
  await screen.findByLabelText('我的备注');
  fireEvent.click(screen.getByRole('button', { name: '移入回收站' }));
  await waitFor(() => expect(api.trash).toHaveBeenCalledWith('capture-1', 1));
  expect(client.getQueryData(key)).toMatchObject({ pages: [{ items: [first, last] }] });
  reject(new Error('网络不可用'));
  await screen.findByText('网络不可用');
  expect(client.getQueryData(key)).toMatchObject({ pages: [{ items: [first, target, last] }] });
});
it('undoes an acknowledged trash using its new revision and closes the undo window after five seconds', async () => {
  const { api } = setup();
  await screen.findByLabelText('我的备注');
  fireEvent.click(screen.getByRole('button', { name: '移入回收站' }));
  fireEvent.click(await screen.findByRole('button', { name: '撤销移入回收站' }));
  await waitFor(() => expect(api.restore).toHaveBeenCalledWith('capture-1', 2));
  await screen.findByText('已恢复到收集箱');
  expect(screen.queryByRole('button', { name: '撤销移入回收站' })).not.toBeInTheDocument();
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole('button', { name: '移入回收站' }));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByRole('button', { name: '撤销移入回收站' })).toBeInTheDocument();
  await act(() => vi.advanceTimersByTimeAsync(5001));
  expect(screen.queryByRole('button', { name: '撤销移入回收站' })).not.toBeInTheDocument();
  vi.useRealTimers();
});
it('keeps acknowledged edits when a follow-up detail read fails', async () => {
  setup({ get: vi.fn().mockResolvedValueOnce(captureFixture()).mockRejectedValue(new Error('offline')) });
  await screen.findByLabelText('我的备注');
  fireEvent.change(screen.getByLabelText('我的备注'), { target: { value: '已确认内容' } });
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  await screen.findByText('修改已保存');
  expect(screen.getByLabelText('我的备注')).toHaveValue('已确认内容');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
