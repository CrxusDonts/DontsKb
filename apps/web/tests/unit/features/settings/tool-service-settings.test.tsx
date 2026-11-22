import { BackendApiError, createBackendClient } from '@dontskb/api-client';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToolServiceSettingsPanel } from '../../../../src/features/settings/tool-service-settings';
import {
  createToolServiceSettingsApi,
  type ToolServiceSettingsApi,
  type ToolServiceSettingsMutation,
} from '../../../../src/features/settings/tool-service-settings-api';

const settings = (provider: 'tavily' | 'e2b' | 'outbound_proxy', extra = {}) => ({
  provider,
  revision: 0,
  enabled: false,
  credentialConfigured: false,
  templateId: null,
  endpointUrl: null,
  credentialStorageReady: true,
  available: false,
  allowInternet: false,
  ...extra,
});
function fake(extra = {}) {
  return {
    get: vi.fn(async (provider: 'tavily' | 'e2b' | 'outbound_proxy') => settings(provider, extra)),
    put: vi.fn(async (provider: 'tavily' | 'e2b' | 'outbound_proxy', body: ToolServiceSettingsMutation) =>
      settings(provider, { ...body, revision: 1, credentialConfigured: !body.clearCredential, apiKey: undefined }),
    ),
  };
}
const group = (name = 'Tavily 网页搜索') => within(screen.getByRole('group', { name }));
afterEach(cleanup);
describe('personal tool service settings', () => {
  it('starts disabled, requires a first key, and saves only configuration', async () => {
    const api = fake();
    render(<ToolServiceSettingsPanel api={api} scope="owner" />);
    const panel = group();
    const key = await panel.findByLabelText('Tavily API Key');
    expect(key).toHaveAttribute('type', 'password');
    expect(panel.getByRole('switch')).not.toBeChecked();
    expect(panel.getByRole('button', { name: '保存 Tavily' })).toBeDisabled();
    fireEvent.change(key, { target: { value: 'test-secret' } });
    fireEvent.click(panel.getByRole('switch'));
    fireEvent.click(panel.getByRole('button', { name: '保存 Tavily' }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(
        'tavily',
        expect.objectContaining({
          baseRevision: 0,
          enabled: true,
          apiKey: 'test-secret',
          clearCredential: false,
          templateId: null,
        }),
      ),
    );
    await panel.findByText('已保存配置，未测试服务连通性。');
    expect(key).toHaveValue('');
  });
  it('retains an existing key when blank and clears it only explicitly', async () => {
    const api = fake({ credentialConfigured: true, enabled: true, revision: 4 });
    render(<ToolServiceSettingsPanel api={api} scope="owner" />);
    const panel = group();
    await panel.findByLabelText('Tavily API Key');
    fireEvent.click(panel.getByRole('button', { name: '保存 Tavily' }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith('tavily', expect.objectContaining({ apiKey: null, clearCredential: false })),
    );
    fireEvent.click(panel.getByRole('button', { name: '清除 Tavily Key' }));
    expect(panel.getByRole('switch')).not.toBeChecked();
    fireEvent.click(panel.getByRole('button', { name: '保存 Tavily' }));
    await waitFor(() =>
      expect(api.put).toHaveBeenLastCalledWith(
        'tavily',
        expect.objectContaining({ apiKey: null, clearCredential: true, enabled: false }),
      ),
    );
  });
  it('validates E2B template only when enabled', async () => {
    const api = fake();
    render(<ToolServiceSettingsPanel api={api} scope="owner" />);
    const panel = group('E2B 代码沙箱');
    fireEvent.change(await panel.findByLabelText('E2B API Key'), { target: { value: 'test-e2b' } });
    fireEvent.click(panel.getByRole('switch', { name: '启用 E2B' }));
    const save = panel.getByRole('button', { name: '保存 E2B' });
    expect(save).toBeDisabled();
    fireEvent.change(panel.getByLabelText('E2B 模板 ID'), { target: { value: 'bad/template' } });
    expect(save).toBeDisabled();
    fireEvent.change(panel.getByLabelText('E2B 模板 ID'), { target: { value: 'my_template-1' } });
    fireEvent.click(save);
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(
        'e2b',
        expect.objectContaining({ templateId: 'my_template-1', allowInternet: false }),
      ),
    );
  });
  it('supports E2B sandbox internet switch with risk warning and resets it when clearing key', async () => {
    const api = fake({ credentialConfigured: true, enabled: true, templateId: 'tpl-1', revision: 2 });
    render(<ToolServiceSettingsPanel api={api} scope="owner" />);
    const panel = group('E2B 代码沙箱');
    const netSwitch = await panel.findByRole('switch', { name: '允许沙箱访问公网' });
    expect(netSwitch).not.toBeChecked();
    expect(panel.queryByText(/风险提示/)).toBeNull();
    fireEvent.click(netSwitch);
    expect(netSwitch).toBeChecked();
    expect(panel.getByText(/风险提示/)).toBeVisible();
    fireEvent.click(panel.getByRole('button', { name: '保存 E2B' }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(
        'e2b',
        expect.objectContaining({ enabled: true, allowInternet: true, templateId: 'tpl-1' }),
      ),
    );
    fireEvent.click(panel.getByRole('button', { name: '清除 E2B Key' }));
    expect(netSwitch).not.toBeChecked();
    expect(netSwitch).toBeDisabled();
    expect(panel.queryByText(/风险提示/)).toBeNull();
  });
  it('hides E2B internet risk warning when E2B itself is toggled off', async () => {
    const api = fake({
      credentialConfigured: true,
      enabled: true,
      allowInternet: true,
      templateId: 'tpl-1',
      revision: 3,
    });
    render(<ToolServiceSettingsPanel api={api} scope="owner" />);
    const panel = group('E2B 代码沙箱');
    expect(await panel.findByText(/风险提示/)).toBeVisible();
    fireEvent.click(panel.getByRole('switch', { name: '启用 E2B' }));
    expect(panel.queryByText(/风险提示/)).toBeNull();
  });
  it('disables saving when deployment credential storage is unavailable', async () => {
    render(<ToolServiceSettingsPanel api={fake({ credentialStorageReady: false })} scope="owner" />);
    const panel = group();
    await panel.findByText(/凭据存储配置未就绪/);
    expect(panel.getByRole('button', { name: '保存 Tavily' })).toBeDisabled();
  });
  it('retries unknown results with the same operation, then creates a new operation after input changes', async () => {
    const api = fake();
    api.put.mockRejectedValue(Error('offline'));
    render(<ToolServiceSettingsPanel api={api} scope="owner" />);
    const panel = group();
    const key = await panel.findByLabelText('Tavily API Key');
    fireEvent.change(key, { target: { value: 'secret-a' } });
    fireEvent.click(panel.getByRole('button', { name: '保存 Tavily' }));
    await panel.findByRole('button', { name: '重试同一保存' });
    fireEvent.click(panel.getByRole('button', { name: '保存 Tavily' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(api.put.mock.calls[1]).toEqual(api.put.mock.calls[0]);
    await panel.findByRole('button', { name: '重试同一保存' });
    fireEvent.change(key, { target: { value: 'secret-b' } });
    fireEvent.click(panel.getByRole('button', { name: '保存 Tavily' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(3));
    expect(api.put.mock.calls[2]![1].operationId).not.toBe(api.put.mock.calls[0]![1].operationId);
    expect(api.put.mock.calls[2]![1].apiKey).toBe('secret-b');
  });
  it('preserves draft and key on conflict; reads latest revision before a separate confirmation', async () => {
    const api = fake({ credentialConfigured: true, revision: 1 });
    api.put.mockRejectedValueOnce(new BackendApiError(409, 'revision_conflict', 'conflict'));
    render(<ToolServiceSettingsPanel api={api} scope="owner" />);
    const panel = group();
    const key = await panel.findByLabelText('Tavily API Key');
    fireEvent.change(key, { target: { value: 'keep-draft' } });
    fireEvent.click(panel.getByRole('switch'));
    fireEvent.click(panel.getByRole('button', { name: '保存 Tavily' }));
    await panel.findByText(/设置已变化，未保存内容和 Key 已保留/);
    api.get.mockImplementation(async provider => settings(provider, { credentialConfigured: true, revision: 8 }));
    fireEvent.click(panel.getByRole('button', { name: '读取最新版本' }));
    const confirm = await panel.findByRole('button', { name: '按最新版本保存 Tavily' });
    expect(key).toHaveValue('keep-draft');
    expect(panel.getByRole('switch')).toBeChecked();
    expect(api.put).toHaveBeenCalledTimes(1);
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(api.put).toHaveBeenLastCalledWith(
        'tavily',
        expect.objectContaining({ baseRevision: 8, apiKey: 'keep-draft', enabled: true }),
      ),
    );
  });
  it('does not persist any key or operation in browser storage', async () => {
    const local = vi.spyOn(Storage.prototype, 'setItem');
    const api = fake();
    api.put.mockRejectedValue(Error('offline'));
    render(<ToolServiceSettingsPanel api={api} scope="owner" />);
    const panel = group();
    fireEvent.change(await panel.findByLabelText('Tavily API Key'), { target: { value: 'memory-only' } });
    fireEvent.click(panel.getByRole('button', { name: '保存 Tavily' }));
    await panel.findByRole('button', { name: '重试同一保存' });
    expect(local).not.toHaveBeenCalled();
    local.mockRestore();
  });
  it('destroys keys on account changes and ignores a late old save', async () => {
    let finish!: (value: ReturnType<typeof settings>) => void;
    const api = fake();
    api.put.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    const view = render(<ToolServiceSettingsPanel api={api} scope="old" />);
    const panel = group();
    fireEvent.change(await panel.findByLabelText('Tavily API Key'), { target: { value: 'old-secret' } });
    fireEvent.click(panel.getByRole('button', { name: '保存 Tavily' }));
    view.rerender(<ToolServiceSettingsPanel api={api} scope="new" />);
    expect(await group().findByLabelText('Tavily API Key')).toHaveValue('');
    await act(async () => finish(settings('tavily', { enabled: true, credentialConfigured: true })));
    expect(group().getByRole('switch')).not.toBeChecked();
    expect(group().queryByText('已保存配置，未测试服务连通性。')).toBeNull();
  });
  it('distinguishes saved keys from a locally unavailable configuration', async () => {
    render(
      <ToolServiceSettingsPanel
        api={fake({ enabled: true, credentialConfigured: true, available: false })}
        scope="owner"
      />,
    );
    expect(await group().findByText('当前已保存配置不可用于新调用；可重新保存 Key，或联系部署管理员。')).toBeVisible();
  });
  it('rejects keys exceeding the public 4096 character limit', async () => {
    render(<ToolServiceSettingsPanel api={fake()} scope="owner" />);
    const panel = group();
    fireEvent.change(await panel.findByLabelText('Tavily API Key'), { target: { value: 'x'.repeat(4097) } });
    expect(panel.getByRole('button', { name: '保存 Tavily' })).toBeDisabled();
    fireEvent.change(panel.getByLabelText('Tavily API Key'), { target: { value: 'x'.repeat(4096) } });
    expect(panel.getByRole('button', { name: '保存 Tavily' })).not.toBeDisabled();
  });
  it('uses the public endpoint and response envelope', async () => {
    const fetcher = vi.fn(
      async (_request: RequestInfo | URL) =>
        new Response(JSON.stringify({ code: 'success', desc: '成功', data: settings('e2b') }), {
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    const api: ToolServiceSettingsApi = createToolServiceSettingsApi(
      createBackendClient('https://example.test', fetcher),
    );
    expect(await api.get('e2b')).toEqual(settings('e2b'));
    const body = {
      operationId: '00000000-0000-4000-8000-000000000001',
      baseRevision: 0,
      enabled: false,
      apiKey: 'synthetic',
      templateId: null,
      clearCredential: false,
    };
    await api.put('e2b', body);
    const request = fetcher.mock.calls[1]![0] as unknown as Request;
    expect(request.url).toBe('https://example.test/api/v1/agent/service-settings/e2b');
    expect(request.method).toBe('PUT');
    expect(await request.json()).toEqual(body);
  });
  it('validates, normalizes, and persists outbound_proxy settings', async () => {
    const api = fake();
    render(<ToolServiceSettingsPanel api={api} scope="owner" />);
    const panel = group('出站代理（技能加载）');
    const urlInput = await panel.findByLabelText('代理地址');
    const keyInput = panel.getByLabelText('访问密钥');
    const toggle = panel.getByRole('switch', { name: '启用出站代理' });
    const save = panel.getByRole('button', { name: '保存代理配置' });

    fireEvent.change(keyInput, { target: { value: 'proxy-token-secret' } });
    fireEvent.click(toggle);
    expect(save).toBeDisabled();
    expect(panel.getByRole('alert')).toHaveTextContent('启用出站代理时必须填写 HTTPS 代理地址');

    for (const invalidUrl of [
      'http://proxy.ddonts.com',
      'https://user:pass@proxy.ddonts.com',
      'https://localhost',
      'https://proxy.ddonts.com?x=1',
      'https://proxy.ddonts.com#frag',
    ]) {
      fireEvent.change(urlInput, { target: { value: invalidUrl } });
      expect(save).toBeDisabled();
    }

    fireEvent.change(urlInput, { target: { value: 'https://proxy.ddonts.com/' } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(
        'outbound_proxy',
        expect.objectContaining({
          baseRevision: 0,
          enabled: true,
          endpointUrl: 'https://proxy.ddonts.com',
          apiKey: 'proxy-token-secret',
          clearCredential: false,
          templateId: null,
        }),
      ),
    );
    await panel.findByText('已保存配置，未测试服务连通性。');
  });
  it('toggles API Key visibility with an accessible aria-pressed button without colliding with service switches', async () => {
    const api = fake();
    render(<ToolServiceSettingsPanel api={api} scope="owner" />);
    const panel = group('Tavily 网页搜索');
    const keyInput = (await panel.findByLabelText('Tavily API Key')) as HTMLInputElement;
    expect(keyInput).toHaveAttribute('type', 'password');
    const toggle = panel.getByRole('button', { name: '显示Tavily API Key' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(panel.getByRole('switch', { name: '启用 Tavily' })).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(keyInput).toHaveAttribute('type', 'text');
    expect(panel.getByRole('button', { name: '隐藏Tavily API Key' })).toHaveAttribute('aria-pressed', 'true');
  });
});
