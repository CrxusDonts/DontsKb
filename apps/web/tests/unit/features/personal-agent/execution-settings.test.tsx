import { BackendApiError, createBackendClient } from '@dontskb/api-client';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExecutionSettingsPanel } from '../../../../src/features/personal-agent/settings/execution-settings';
import { createExecutionSettingsApi } from '../../../../src/features/personal-agent/settings/execution-settings-api';

const values = { activeMillis: 3600000, modelRequests: 128, toolCalls: 512, outputTokens: 1048576 };
const settings = {
  revision: 1,
  requested: values,
  effective: values,
  deploymentBounds: { activeMillis: 14400000, modelRequests: 512, toolCalls: 2048, outputTokens: 4194304 },
  limitedFields: [] as ('activeMillis' | 'modelRequests' | 'toolCalls' | 'outputTokens')[],
};
afterEach(() => {
  cleanup();
  localStorage.clear();
});
describe('execution settings', () => {
  it('starts collapsed, shows defaults and saves minutes as milliseconds', async () => {
    const api = { get: vi.fn().mockResolvedValue(settings), put: vi.fn().mockResolvedValue(settings) };
    render(<ExecutionSettingsPanel api={api} scope="owner" />);
    expect(screen.queryByLabelText('最长运行时间')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /执行限制/ }));
    const input = await screen.findByLabelText('最长运行时间');
    expect(input).toHaveValue(60);
    fireEvent.change(input, { target: { value: '90' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(
        expect.objectContaining({ baseRevision: 1, requested: { ...values, activeMillis: 5400000 } }),
      ),
    );
  });
  it('retains an unknown operation across remount and retries it', async () => {
    const api = {
      get: vi.fn().mockResolvedValue(settings),
      put: vi.fn().mockRejectedValueOnce(new Error('lost')).mockResolvedValue(settings),
    };
    const view = render(<ExecutionSettingsPanel api={api} scope="owner" />);
    fireEvent.click(screen.getByRole('button', { name: /执行限制/ }));
    await screen.findByLabelText('最长运行时间');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText('保存结果尚未确认。');
    const intent = api.put.mock.calls[0]?.[0];
    view.unmount();
    render(<ExecutionSettingsPanel api={api} scope="owner" />);
    fireEvent.click(screen.getByRole('button', { name: /执行限制/ }));
    fireEvent.click(await screen.findByRole('button', { name: '确认保存结果' }));
    await waitFor(() => expect(api.put).toHaveBeenLastCalledWith(intent));
  });
  it('preserves draft on revision conflict until explicitly loading latest', async () => {
    const api = {
      get: vi
        .fn()
        .mockResolvedValueOnce(settings)
        .mockResolvedValueOnce({ ...settings, revision: 2 }),
      put: vi.fn().mockRejectedValue(new BackendApiError(409, 'revision_conflict', 'conflict')),
    };
    render(<ExecutionSettingsPanel api={api} scope="owner" />);
    fireEvent.click(screen.getByRole('button', { name: /执行限制/ }));
    const input = await screen.findByLabelText('最长运行时间');
    fireEvent.change(input, { target: { value: '90' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText('设置已变化，草稿已保留。');
    expect(input).toHaveValue(90);
    fireEvent.click(screen.getByRole('button', { name: '载入最新内容' }));
    await waitFor(() => expect(input).toHaveValue(60));
  });
  it('shows deployment restriction and validates minimum output', async () => {
    const api = {
      get: vi.fn().mockResolvedValue({
        ...settings,
        effective: { ...values, modelRequests: 64 },
        deploymentBounds: { ...settings.deploymentBounds, modelRequests: 64 },
        limitedFields: ['modelRequests'],
      }),
      put: vi.fn(),
    };
    render(<ExecutionSettingsPanel api={api} scope="owner" />);
    fireEvent.click(screen.getByRole('button', { name: /执行限制/ }));
    expect(await screen.findByText(/当前生效 64 次/)).toBeInTheDocument();
    expect(screen.getByLabelText('最多模型请求')).toHaveValue(128);
    fireEvent.change(screen.getByLabelText('最多模型请求'), { target: { value: '64' } });
    fireEvent.change(screen.getByLabelText('最多输出 token'), { target: { value: '16383' } });
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  });
  it('retries failed loading locally', async () => {
    const api = { get: vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValue(settings), put: vi.fn() };
    render(<ExecutionSettingsPanel api={api} scope="owner" />);
    fireEvent.click(screen.getByRole('button', { name: /执行限制/ }));
    await screen.findByText('执行限制读取失败，请重试。');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByLabelText('最长运行时间')).toHaveValue(60);
  });
  it('uses the public endpoint and envelope without an owner field', async () => {
    const fetcher = vi.fn(
      async (_request: RequestInfo | URL) =>
        new Response(JSON.stringify({ code: 'success', desc: '成功', data: settings }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    const api = createExecutionSettingsApi(createBackendClient('https://example.test', fetcher));
    expect(await api.get()).toEqual(settings);
    const mutation = { operationId: '00000000-0000-4000-8000-000000000001', baseRevision: 1, requested: values };
    await api.put(mutation);
    const request = fetcher.mock.calls[1]?.[0] as unknown as Request;
    expect(request.url).toBe('https://example.test/api/v1/agent/execution-settings');
    expect(request.method).toBe('PUT');
    expect(await request.json()).toEqual(mutation);
  });

  it('ignores a late response after switching owners', async () => {
    let resolveOld!: (value: typeof settings) => void;
    const oldApi = {
      get: vi.fn(
        () =>
          new Promise<typeof settings>(resolve => {
            resolveOld = resolve;
          }),
      ),
      put: vi.fn(),
    };
    const newApi = {
      get: vi.fn().mockResolvedValue({ ...settings, requested: { ...values, modelRequests: 42 } }),
      put: vi.fn(),
    };
    const view = render(<ExecutionSettingsPanel api={oldApi} scope="old" />);
    view.rerender(<ExecutionSettingsPanel api={newApi} scope="new" />);
    fireEvent.click(screen.getByRole('button', { name: /执行限制/ }));
    expect(await screen.findByLabelText('最多模型请求')).toHaveValue(42);
    resolveOld(settings);
    await waitFor(() => expect(screen.getByLabelText('最多模型请求')).toHaveValue(42));
  });

  it.each(['success', 'rejected'])('keeps newer pending intent when an old request is %s', async outcome => {
    let finish!: (value: typeof settings) => void;
    let reject!: (reason: Error) => void;
    const oldResult = new Promise<typeof settings>((resolve, fail) => {
      finish = resolve;
      reject = fail;
    });
    const api = {
      get: vi.fn().mockResolvedValue(settings),
      put: vi
        .fn()
        .mockImplementationOnce(() => oldResult)
        .mockResolvedValueOnce(settings)
        .mockRejectedValueOnce(Error('lost')),
    };
    const view = render(<ExecutionSettingsPanel api={api} scope="owner" />);
    fireEvent.click(screen.getByRole('button', { name: /执行限制/ }));
    await screen.findByLabelText('最长运行时间');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    view.unmount();
    render(<ExecutionSettingsPanel api={api} scope="owner" />);
    fireEvent.click(screen.getByRole('button', { name: /执行限制/ }));
    fireEvent.click(await screen.findByRole('button', { name: '确认保存结果' }));
    await screen.findByRole('button', { name: '保存' });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText('保存结果尚未确认。');
    const newer = api.put.mock.calls[2]?.[0];
    await act(async () => {
      if (outcome === 'success') finish(settings);
      else reject(new BackendApiError(409, 'revision_conflict', 'conflict'));
      await oldResult.catch(() => {});
    });
    const saved = JSON.parse(localStorage.getItem(JSON.stringify(['dontskb:execution-settings-intent:v1', 'owner']))!);
    expect(saved.operationId).toBe(newer.operationId);
  });
  it('preserves non-integral minute values when editing another field and accepts millisecond precision', async () => {
    const fractional = { ...settings, requested: { ...values, activeMillis: 90001 } };
    const api = { get: vi.fn().mockResolvedValue(fractional), put: vi.fn().mockResolvedValue(fractional) };
    render(<ExecutionSettingsPanel api={api} scope="owner" />);
    fireEvent.click(screen.getByRole('button', { name: /执行限制/ }));
    await screen.findByLabelText('最长运行时间');
    fireEvent.change(screen.getByLabelText('最多模型请求'), { target: { value: '129' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(
        expect.objectContaining({ requested: { ...values, activeMillis: 90001, modelRequests: 129 } }),
      ),
    );
    fireEvent.change(screen.getByLabelText('最长运行时间'), { target: { value: '1.5' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() =>
      expect(api.put).toHaveBeenLastCalledWith(
        expect.objectContaining({ requested: expect.objectContaining({ activeMillis: 90000 }) }),
      ),
    );
  });
});
