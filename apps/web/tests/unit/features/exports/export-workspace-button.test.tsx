import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode } from 'react';

import {
  ExportWorkspaceButton,
  type WorkspaceExportApi,
} from '../../../../src/features/exports/export-workspace-button';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  return {
    promise: new Promise<T>((res, rej) => { resolve = res; reject = rej; }),
    resolve,
    reject,
  };
}

const blobUrls = new Map<string, Blob>();

beforeEach(() => {
  blobUrls.clear();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  vi.stubGlobal('URL', Object.assign(URL, {
    createObjectURL: vi.fn((blob: Blob) => {
      const url = `blob:workspace-export-${blobUrls.size}`;
      blobUrls.set(url, blob);
      return url;
    }),
    revokeObjectURL: vi.fn((url: string) => { blobUrls.delete(url); }),
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('ExportWorkspaceButton', () => {
  it('flushes once before downloading and ignores duplicate clicks while the flush is pending', async () => {
    const gate = deferred<void>();
    const beforeExport = vi.fn(() => gate.promise);
    const download = vi.fn(async () => ({ filename: 'workspace.zip', blob: new Blob(['zip']) }));
    render(<ExportWorkspaceButton api={{ download }} beforeExport={beforeExport} />);
    const button = screen.getByRole('button', { name: '导出 Markdown 与附件' });

    await act(async () => {
      button.click();
      button.click();
    });

    expect(beforeExport).toHaveBeenCalledTimes(1);
    expect(download).not.toHaveBeenCalled();
    expect(button).toHaveAttribute('aria-disabled', 'true');

    gate.resolve();
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
  });

  it('downloads the complete Blob under the server filename and revokes its temporary URL', async () => {
    const archive = new Blob(['complete archive']);
    let clicked: { href: string; filename: string } | undefined;
    vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(function (this: HTMLAnchorElement) {
      clicked = { href: this.href, filename: this.download };
    });
    const api: WorkspaceExportApi = {
      download: async () => ({ filename: 'dontskb-export-2026-09-07.zip', blob: archive }),
    };
    render(<ExportWorkspaceButton api={api} />);

    await userEvent.click(screen.getByRole('button', { name: '导出 Markdown 与附件' }));
    await waitFor(() => expect(clicked?.filename).toBe('dontskb-export-2026-09-07.zip'));
    expect(document.querySelector('a[download]')).toBeNull();

    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith(clicked!.href));
    expect(blobUrls.size).toBe(0);
  });

  it('explains a disabled save gate and never starts a stale export', async () => {
    const download = vi.fn();
    render(<ExportWorkspaceButton api={{ download }} disabledReason="请先处理待恢复的本地草稿。" />);

    expect(screen.getByRole('button', { name: '导出 Markdown 与附件' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('请先处理待恢复的本地草稿。');
    expect(download).not.toHaveBeenCalled();
  });

  it('shows a failed flush, keeps the draft gate retryable and downloads only after a successful retry', async () => {
    const beforeExport = vi.fn()
      .mockRejectedValueOnce(new Error('当前修改尚未保存到服务器，请重试保存后再导出。'))
      .mockResolvedValueOnce(undefined);
    const download = vi.fn(async () => ({ filename: 'retry.zip', blob: new Blob(['zip']) }));
    render(<ExportWorkspaceButton api={{ download }} beforeExport={beforeExport} />);
    const button = screen.getByRole('button', { name: '导出 Markdown 与附件' });

    await userEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('当前修改尚未保存到服务器');
    expect(download).not.toHaveBeenCalled();
    expect(button).toBeEnabled();

    await userEvent.click(button);
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('aborts an unmounted request and never downloads its late result', async () => {
    let requestSignal: AbortSignal | undefined;
    const gate = deferred<{ filename: string; blob: Blob }>();
    const click = vi.mocked(HTMLAnchorElement.prototype.click);
    const mounted = render(<ExportWorkspaceButton api={{
      download: (signal) => {
        requestSignal = signal;
        return gate.promise;
      },
    }} />);

    await userEvent.click(screen.getByRole('button', { name: '导出 Markdown 与附件' }));
    mounted.unmount();
    expect(requestSignal?.aborted).toBe(true);
    await act(async () => gate.resolve({ filename: 'late.zip', blob: new Blob(['late']) }));

    expect(click).not.toHaveBeenCalled();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it('still downloads after StrictMode replays the mount effect', async () => {
    const download = vi.fn(async () => ({ filename: 'strict.zip', blob: new Blob(['strict']) }));
    render(<StrictMode><ExportWorkspaceButton api={{ download }} /></StrictMode>);

    await userEvent.click(screen.getByRole('button', { name: '导出 Markdown 与附件' }));

    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1));
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('releases every Blob URL when another export starts before the previous release timer', async () => {
    vi.useFakeTimers();
    const download = vi.fn(async () => ({ filename: 'repeat.zip', blob: new Blob(['repeat']) }));
    render(<ExportWorkspaceButton api={{ download }} />);
    const button = screen.getByRole('button', { name: '导出 Markdown 与附件' });

    fireEvent.click(button);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(button);
    await act(async () => { await Promise.resolve(); });
    expect(URL.createObjectURL).toHaveBeenCalledTimes(2);

    await act(async () => { await vi.runAllTimersAsync(); });
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
    expect(blobUrls.size).toBe(0);
  });
});
