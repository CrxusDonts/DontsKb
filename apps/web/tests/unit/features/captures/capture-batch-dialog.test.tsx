import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { CaptureBatchDialog } from '../../../../src/features/captures/workflow/capture-batch-dialog';
import {
  type CaptureWorkflowApi,
  CaptureWorkflowConflict,
} from '../../../../src/features/captures/workflow/capture-workflow-api';
import { useCaptureBatch } from '../../../../src/features/captures/workflow/use-capture-batch';
import { confirmAction } from '../../../../src/ui/confirm-action';
import { captureFixture } from './capture-fixture';

vi.mock('@tanstack/react-router', () => ({ useRouter: () => undefined }));
vi.mock('../../../../src/features/auth/logout-button', () => ({ useLogoutDeparture: () => () => () => {} }));
vi.mock('../../../../src/ui/confirm-action', () => ({ confirmAction: vi.fn().mockResolvedValue(false) }));
const first = captureFixture();
const second = { ...first, id: 'second', displayTitle: '第二材料', revision: 8 };
function setup(overrides: Partial<CaptureWorkflowApi> = {}) {
  const api: CaptureWorkflowApi = {
    pages: async () => [],
    batch: vi.fn(async () => ({ clientOperationId: 'op', items: [] })),
    preview: vi.fn(async input => ({ ...input, digest: 'digest', markdown: '原文预览' })),
    confirm: vi.fn(async () => ({ clientOperationId: 'op', documentId: 'doc', webPath: '/documents/doc', items: [] })),
    ...overrides,
  };
  function Demo() {
    const [selected, setSelected] = useState([first, second]);
    const batch = useCaptureBatch({ api, selected, onComplete: () => {} });
    const [open, setOpen] = useState(true);
    return open ? (
      <>
        <button onClick={() => batch.setMode('merge')}>开始合并</button>
        <CaptureBatchDialog
          batch={batch}
          selected={selected}
          onSelectionChange={ids => setSelected(ids.map(id => [first, second].find(item => item.id === id)!))}
          pages={[{ id: 'page', title: '已有页面' }]}
          pagesLoading={false}
          onClose={() => setOpen(false)}
        />
      </>
    ) : (
      <p>已关闭</p>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Demo />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: '开始合并' }));
  return api;
}
it('orders and removes materials before creating a read-only preview, then confirms it', async () => {
  const api = setup();
  fireEvent.click(screen.getByRole('button', { name: `下移 ${first.displayTitle}` }));
  fireEvent.keyDown(screen.getByRole('textbox', { name: '整理页面标题' }), { key: 'Enter', isComposing: true });
  expect(api.preview).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '生成预览' }));
  await screen.findByText('原文预览');
  expect(api.preview).toHaveBeenCalledWith(
    expect.objectContaining({
      items: [
        { id: 'second', baseRevision: 8 },
        { id: first.id, baseRevision: first.revision },
      ],
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: '确认生成页面' }));
  await screen.findByRole('link', { name: '打开页面' });
});
it('keeps an unknown confirmation open and retries the same digest; conflicts offer refresh', async () => {
  const confirm = vi
    .fn()
    .mockRejectedValueOnce(new Error('lost'))
    .mockRejectedValueOnce(new CaptureWorkflowConflict('changed'));
  const api = setup({ confirm });
  fireEvent.click(screen.getByRole('button', { name: '生成预览' }));
  fireEvent.click(await screen.findByRole('button', { name: '确认生成页面' }));
  await screen.findByRole('button', { name: '重试同一预览' });
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  await screen.findByText('正在处理，请稍候');
  expect(screen.getByRole('dialog')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '重试同一预览' }));
  await screen.findByRole('button', { name: '刷新并重新选择' });
  expect(confirm.mock.calls[0]).toEqual(confirm.mock.calls[1]);
  expect(api.preview).toHaveBeenCalledOnce();
  expect(screen.queryByText('原文预览')).toBeNull();
});
it('asks before discarding changed settings and closes when the last material is removed', async () => {
  setup();
  fireEvent.change(screen.getByRole('textbox', { name: '整理页面标题' }), { target: { value: '未提交标题' } });
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  await waitFor(() => expect(confirmAction).toHaveBeenCalled());
  expect(screen.getByRole('dialog')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: `移出 ${first.displayTitle}` }));
  fireEvent.click(screen.getByRole('button', { name: '移出 第二材料' }));
  await screen.findByText('已关闭');
});
