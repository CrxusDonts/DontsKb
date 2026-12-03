// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MobileUpdate } from '../../../../src/features/settings/mobile-update';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
afterEach(() => {
  cleanup();
  invoke.mockReset();
});
const base = {
  installedVersion: '0.1.2',
  installedCode: 1002,
  phase: 'idle',
  available: null,
  received: 0,
  total: 0,
  error: null,
};

it('reads the installed native version and manually checks the Android channel', async () => {
  invoke.mockResolvedValue(base);
  render(<MobileUpdate />);
  expect(await screen.findByText('当前版本 0.1.2')).toBeTruthy();
  invoke.mockResolvedValue({ ...base, phase: 'current' });
  fireEvent.click(screen.getByRole('button', { name: '检查更新' }));
  await screen.findByText('已是最新版本');
  expect(invoke).toHaveBeenCalledWith('mobile_check_update');
});

it('keeps release notes as text, supports download cancellation and permission retry', async () => {
  const available = { version: '0.1.3', notes: '<script>unsafe</script>', size: 16000000 };
  invoke.mockResolvedValue({ ...base, phase: 'available', available });
  render(<MobileUpdate />);
  await screen.findByText('发现新版本 0.1.3');
  expect(screen.getByText(available.notes).tagName).toBe('P');
  invoke.mockResolvedValue({ ...base, available, phase: 'downloading', received: 8000000, total: 16000000 });
  fireEvent.click(screen.getByRole('button', { name: '下载更新' }));
  await screen.findByRole('progressbar');
  invoke.mockResolvedValue({ ...base, available, phase: 'available' });
  fireEvent.click(screen.getByRole('button', { name: '取消下载' }));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith('mobile_cancel_update'));
  invoke.mockResolvedValue({ ...base, available, phase: 'ready' });
  fireEvent.click(await screen.findByRole('button', { name: '下载更新' }));
  await screen.findByRole('button', { name: '安装更新' });
  invoke.mockResolvedValue({ result: 'permission' });
  fireEvent.click(screen.getByRole('button', { name: '安装更新' }));
  await screen.findByText('请在系统设置中允许安装应用，返回后再次点击“安装更新”。');
  expect(screen.getByRole('button', { name: '安装更新' })).toBeTruthy();
});

it('shows network errors without claiming the app is current and allows retry', async () => {
  invoke.mockResolvedValue({ ...base, phase: 'error', error: '无法连接更新服务器，请检查网络后重试。' });
  render(<MobileUpdate />);
  await screen.findByRole('alert');
  expect(screen.queryByText('已是最新版本')).toBeNull();
  expect(screen.getByRole('button', { name: '检查更新' })).toBeTruthy();
});

it('shows an indeterminate download until the native updater reports the total size', async () => {
  invoke.mockResolvedValue({ ...base, phase: 'downloading', received: 2048 });
  render(<MobileUpdate />);
  const status = await screen.findByText('正在下载安装包…');
  expect(status.querySelector('[data-slot="spinner"]')).toBeTruthy();
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.queryByText(/100%/)).toBeNull();
});
