import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { clearNotifications, NotificationViewport, notify } from '../../../src/ui/notifications';
import { ToastNotice } from '../../../src/ui/toast-notice';

afterEach(() => {
  cleanup();
  clearNotifications();
  vi.useRealTimers();
});
it('replaces a topic and expires only the latest success, leaving independent undo intact', async () => {
  vi.useFakeTimers();
  render(
    <>
      <NotificationViewport />
      <ToastNotice action={<button type="button">撤销删除</button>}>真实删除回执</ToastNotice>
    </>,
  );
  act(() => {
    notify({ topic: 'export', tone: 'success', message: '第一次导出' });
  });
  await act(async () => vi.advanceTimersByTime(1800));
  act(() => {
    notify({ topic: 'export', tone: 'success', message: '第二次导出' });
  });
  expect(screen.queryByText('第一次导出')).not.toBeInTheDocument();
  await act(async () => vi.advanceTimersByTime(1200));
  expect(screen.getByText('第二次导出')).toBeVisible();
  await act(async () => vi.advanceTimersByTime(1600));
  expect(screen.queryByText('第二次导出')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '撤销删除' })).toBeVisible();
});
it('keeps errors until dismissed and invokes only the supplied recovery callback', async () => {
  vi.useFakeTimers();
  const retry = vi.fn(async () => {
    notify({ topic: 'import', tone: 'success', message: '列表已刷新' });
  });
  render(<NotificationViewport />);
  act(() => {
    notify({
      topic: 'import',
      tone: 'error',
      message: '写入已确认，列表刷新失败',
      onRetry: retry,
      retryLabel: '重试刷新',
    });
  });
  await act(async () => vi.advanceTimersByTime(10000));
  expect(screen.getByRole('alert')).toHaveTextContent('写入已确认');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '重试刷新' })));
  expect(retry).toHaveBeenCalledTimes(1);
  expect(screen.getByText('列表已刷新')).toBeVisible();
  act(() => {
    notify({ topic: 'export', tone: 'error', message: '导出失败' });
  });
  fireEvent.click(screen.getAllByRole('button', { name: '关闭通知' }).at(-1)!);
  expect(screen.queryByText('导出失败')).not.toBeInTheDocument();
});
