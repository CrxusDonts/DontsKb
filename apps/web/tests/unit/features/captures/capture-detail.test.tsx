import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { LogoutButton, SessionBoundary } from '../../../../src/features/auth/logout-button';
import {
  type CaptureDetailApi,
  CaptureRevisionConflictError,
  captureKeys,
} from '../../../../src/features/captures/capture-api';
import { CaptureDetail } from '../../../../src/features/captures/detail/capture-detail';
import { confirmAction } from '../../../../src/ui/confirm-action';
import { deferred } from '../../../support/deferred';
import { captureFixture } from './capture-fixture';

vi.mock('../../../../src/ui/confirm-action', () => ({ confirmAction: vi.fn().mockResolvedValue(false) }));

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
  const session = { hasSession: async () => true, logout: vi.fn().mockResolvedValue({ remoteRevoked: true }) };
  const view = (id: string) => (
    <QueryClientProvider client={client}>
      <SessionBoundary session={session}>
        <LogoutButton />
        <CaptureDetail id={id} api={api} onBack={vi.fn()} />
      </SessionBoundary>
    </QueryClientProvider>
  );
  const rendered = render(view(capture.id));
  return { api, client, session, unmount: rendered.unmount, open: (id: string) => rendered.rerender(view(id)) };
}
it('shows immutable source and preview separately, focuses h1 and submits only user fields with baseRevision', async () => {
  const { api } = setup();
  expect(await screen.findByRole('heading', { level: 1, name: '站点标题' })).toHaveFocus();
  expect(screen.getByLabelText('原始输入')).toHaveTextContent('https://example.com/article');
  expect(screen.getByLabelText('链接预览')).toHaveTextContent('文章摘要');
  expect(screen.queryByRole('button', { name: '保存修改' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '取消修改' })).not.toBeInTheDocument();
  expect(
    screen.getByLabelText('链接预览').compareDocumentPosition(screen.getByLabelText('我的标题')) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.change(screen.getByLabelText('我的标题'), { target: { value: '我的理解' } });
  fireEvent.change(screen.getByLabelText('我的备注'), { target: { value: '保留想法' } });
  expect(screen.getByRole('button', { name: '整理成文章' })).toHaveClass('bg-kb-primary');
  expect(screen.getByRole('button', { name: '关联已有页面' })).not.toHaveClass('bg-kb-primary');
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
  fireEvent.pointerDown(screen.getByRole('button', { name: '更多操作' }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole('menuitem', { name: '移入回收站' }));
  await waitFor(() => expect(api.trash).toHaveBeenCalledWith('capture-1', 1));
  expect(client.getQueryData(key)).toMatchObject({ pages: [{ items: [first, last] }] });
  reject(new Error('网络不可用'));
  await screen.findByText('网络不可用');
  expect(client.getQueryData(key)).toMatchObject({ pages: [{ items: [first, target, last] }] });
});
it('undoes an acknowledged trash using its new revision and closes the undo window after five seconds', async () => {
  const { api } = setup();
  await screen.findByLabelText('我的备注');
  fireEvent.pointerDown(screen.getByRole('button', { name: '更多操作' }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole('menuitem', { name: '移入回收站' }));
  fireEvent.click(await screen.findByRole('button', { name: '撤销移入回收站' }));
  await waitFor(() => expect(api.restore).toHaveBeenCalledWith('capture-1', 2));
  await screen.findByText('已恢复到收集箱');
  expect(screen.queryByRole('button', { name: '撤销移入回收站' })).not.toBeInTheDocument();
  fireEvent.pointerDown(screen.getByRole('button', { name: '更多操作' }), { button: 0, ctrlKey: false });
  const trashAgain = await screen.findByRole('menuitem', { name: '移入回收站' });
  vi.useFakeTimers();
  fireEvent.click(trashAgain);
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
  fireEvent.change(screen.getByLabelText('我的备注'), { target: { value: '继续编辑' } });
  expect(screen.getByText('有修改尚未保存')).toBeInTheDocument();
  expect(screen.queryByText('修改已保存')).not.toBeInTheDocument();
});

it('restoring A while editing B never changes B identity, title, input or save target', async () => {
  const a = captureFixture(),
    b = captureFixture({ id: 'capture-b', displayTitle: '卡片 B', note: 'B 原文' });
  const { api, open } = setup({ get: vi.fn().mockImplementation(async id => (id === a.id ? a : b)) });
  await screen.findByLabelText('我的备注');
  fireEvent.pointerDown(screen.getByRole('button', { name: '更多操作' }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole('menuitem', { name: '移入回收站' }));
  await screen.findByRole('button', { name: '撤销移入回收站' });
  open(b.id);
  await screen.findByRole('heading', { name: '卡片 B', level: 1 });
  fireEvent.change(screen.getByLabelText('我的备注'), { target: { value: 'B 本地修改' } });
  fireEvent.click(screen.getByRole('button', { name: '撤销移入回收站' }));
  await waitFor(() => expect(api.restore).toHaveBeenCalledWith(a.id, 2));
  await waitFor(() => expect(screen.queryByRole('button', { name: '撤销移入回收站' })).not.toBeInTheDocument());
  expect(screen.getByRole('heading', { level: 1, name: '卡片 B' })).toBeVisible();
  expect(screen.getByLabelText('我的备注')).toHaveValue('B 本地修改');
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  await waitFor(() =>
    expect(api.update).toHaveBeenCalledWith(b.id, { baseRevision: 1, userTitle: null, note: 'B 本地修改' }),
  );
});
it('active logout respects dirty confirmation and only signs out after explicit discard', async () => {
  const { session } = setup();
  await screen.findByLabelText('我的备注');
  fireEvent.change(screen.getByLabelText('我的备注'), { target: { value: '尚未保存' } });
  vi.mocked(confirmAction).mockResolvedValueOnce(false);
  fireEvent.click(screen.getByRole('button', { name: '退出登录' }));
  await waitFor(() => expect(confirmAction).toHaveBeenCalled());
  expect(session.logout).not.toHaveBeenCalled();
  expect(screen.getByLabelText('我的备注')).toHaveValue('尚未保存');
  vi.mocked(confirmAction).mockResolvedValueOnce(true);
  fireEvent.click(screen.getByRole('button', { name: '退出登录' }));
  await waitFor(() => expect(session.logout).toHaveBeenCalledOnce());
  expect(await screen.findByRole('button', { name: '登录' })).toBeVisible();
});
it('active logout cannot discard a pending mutation, and works after it settles', async () => {
  let finish!: () => void;
  const { session, api } = setup({
    update: vi.fn().mockImplementation(
      () =>
        new Promise(resolve => {
          finish = () =>
            resolve({
              captureId: 'capture-1',
              revision: 2,
              previewStatus: 'ready',
              duplicateUrl: false,
              webPath: '/captures/capture-1',
            });
        }),
    ),
  });
  await screen.findByLabelText('我的备注');
  fireEvent.change(screen.getByLabelText('我的备注'), { target: { value: '正在提交' } });
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  await waitFor(() => expect(api.update).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole('button', { name: '退出登录' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '退出登录' })).toBeEnabled());
  expect(session.logout).not.toHaveBeenCalled();
  expect(screen.getByLabelText('我的备注')).toHaveValue('正在提交');
  await act(async () => finish());
  await screen.findByText('修改已保存');
  fireEvent.click(screen.getByRole('button', { name: '退出登录' }));
  await waitFor(() => expect(session.logout).toHaveBeenCalledOnce());
});
it('undo fences an older in-flight list response before restoring list membership', async () => {
  const { client } = setup();
  const key = captureKeys.list({});
  client.setQueryData(key, { pages: [{ items: [captureFixture()], nextCursor: null }], pageParams: [undefined] });
  await screen.findByLabelText('我的备注');
  fireEvent.pointerDown(screen.getByRole('button', { name: '更多操作' }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole('menuitem', { name: '移入回收站' }));
  await screen.findByRole('button', { name: '撤销移入回收站' });
  let finish!: () => void;
  let signal!: AbortSignal;
  const oldRequest = client
    .query({
      queryKey: key,
      queryFn: context => {
        signal = context.signal;
        return new Promise(resolve => {
          finish = () => resolve({ pages: [{ items: [], nextCursor: null }], pageParams: [undefined] });
        });
      },
    })
    .catch(() => undefined);
  fireEvent.click(screen.getByRole('button', { name: '撤销移入回收站' }));
  await screen.findByText('已恢复到收集箱');
  await act(async () => {
    finish();
    await oldRequest;
  });
  expect(signal.aborted).toBe(true);
  expect(client.getQueryData(key)).toMatchObject({
    pages: [{ items: [{ id: 'capture-1', revision: 3, trashedAt: null }] }],
  });
});

it('does not republish a late detail reload after unmount and clearing session caches', async () => {
  const pending = deferred<ReturnType<typeof captureFixture>>();
  const get = vi
    .fn()
    .mockResolvedValueOnce(captureFixture())
    .mockImplementationOnce(() => pending.promise);
  const { client, unmount } = setup({ get, update: vi.fn().mockRejectedValue(new CaptureRevisionConflictError()) });
  await screen.findByLabelText('我的备注');
  fireEvent.change(screen.getByLabelText('我的备注'), { target: { value: '本地修改' } });
  fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  fireEvent.click(await screen.findByRole('button', { name: '重新载入服务器版本' }));
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  unmount();
  client.clear();
  await act(async () => pending.resolve(captureFixture({ revision: 3, note: '晚到的服务器版本' })));
  expect(client.getQueryData(captureKeys.detail('capture-1'))).toBeUndefined();
  expect(client.getQueryCache().getAll()).toHaveLength(0);
});
