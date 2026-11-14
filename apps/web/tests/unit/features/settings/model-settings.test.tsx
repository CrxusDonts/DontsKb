import { BackendApiError } from '@dontskb/api-client';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { ModelSettingsPanel } from '../../../../src/features/settings/model-settings';

afterEach(() => onlineManager.setOnline(true));

const personal = {
  revision: 1,
  baseUrl: 'https://provider.example/v1',
  modelName: 'old-model',
  enabled: true,
  hasApiKey: true,
  source: 'personal' as const,
  credentialStorageReady: true,
  apiStyle: 'responses' as const,
};
function setup(initial = personal) {
  const api = {
    get: vi.fn().mockResolvedValue(initial),
    save: vi.fn().mockImplementation(async input => ({
      ...personal,
      revision: input.baseRevision + 1,
      modelName: input.modelName,
    })),
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ModelSettingsPanel api={api} scope="owner-origin" />
    </QueryClientProvider>,
  );
  return { api, client, user: userEvent.setup() };
}
it('explicitly enables native reasoning summaries without changing stored credentials', async () => {
  const { api, user } = setup();
  await screen.findByText('Responses API');
  const summary = screen.getByRole('switch', { name: '显示推理摘要' });
  expect(summary).not.toBeChecked();
  await user.click(summary);
  await user.click(screen.getByRole('button', { name: '保存配置' }));
  await waitFor(() => expect(api.save).toHaveBeenCalledOnce());
  expect(api.save.mock.calls[0]?.[0]).toMatchObject({ reasoningSummary: true, apiKey: null });
});
it('uses the Responses-only settings form and never prefills a saved key', async () => {
  const { api, user, client } = setup();
  expect(await screen.findByText('Responses API')).toBeVisible();
  expect(screen.getByLabelText('API Key')).toHaveValue('');
  await user.clear(screen.getByLabelText('模型名称'));
  await user.type(screen.getByLabelText('模型名称'), 'new-model');
  await user.click(screen.getByRole('button', { name: '保存配置' }));
  await waitFor(() => expect(api.save).toHaveBeenCalledOnce());
  expect(api.save.mock.calls[0]?.[0]).toMatchObject({ baseRevision: 1, modelName: 'new-model', apiKey: null });
  expect(screen.queryByText('Chat Completions')).toBeNull();
  expect(
    JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map(query => query.state.data),
    ),
  ).not.toContain('apiKey');
});
it('clears a newly entered key after save and keeps it out of query and mutation caches', async () => {
  const { api, user, client } = setup();
  await screen.findByText('Responses API');
  await user.type(screen.getByLabelText('API Key'), 'synthetic-private-key');
  await user.click(screen.getByRole('button', { name: '保存配置' }));
  await waitFor(() => expect(screen.getByLabelText('API Key')).toHaveValue(''));
  expect(api.save.mock.calls[0]?.[0].apiKey).toBe('synthetic-private-key');
  expect(
    JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map(query => query.state.data),
    ),
  ).not.toContain('synthetic-private-key');
  expect(client.getMutationCache().getAll()).toHaveLength(0);
});
it('preserves conflicting local input until explicit reload and then uses the new revision', async () => {
  const { api, user } = setup();
  await screen.findByText('Responses API');
  api.save.mockRejectedValueOnce(new BackendApiError(409, 'revision_conflict', 'changed'));
  await user.type(screen.getByLabelText('API Key'), 'unsaved-key');
  await user.click(screen.getByRole('button', { name: '保存配置' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('其他设备');
  expect(screen.getByLabelText('API Key')).toHaveValue('unsaved-key');
  api.get.mockResolvedValue({ ...personal, revision: 5, modelName: 'remote-model' });
  await user.click(screen.getByRole('button', { name: '重新加载当前配置' }));
  await waitFor(() => expect(screen.getByLabelText('模型名称')).toHaveValue('remote-model'));
  expect(screen.getByLabelText('API Key')).toHaveValue('');
  await user.click(screen.getByRole('button', { name: '保存配置' }));
  await waitFor(() => expect(api.save).toHaveBeenCalledTimes(2));
  expect(api.save.mock.calls[1]?.[0].baseRevision).toBe(5);
});
it('retries an unknown save using the same operation', async () => {
  const { api, user } = setup();
  await screen.findByText('Responses API');
  api.save.mockRejectedValueOnce(new Error('network'));
  await user.click(screen.getByRole('button', { name: '保存配置' }));
  await screen.findByRole('alert');
  await user.click(screen.getByRole('button', { name: '重试保存' }));
  await waitFor(() => expect(api.save).toHaveBeenCalledTimes(2));
  expect(api.save.mock.calls[1]?.[0]).toEqual(api.save.mock.calls[0]?.[0]);
});

it('blocks saving when server key storage is unavailable', async () => {
  setup({ ...personal, credentialStorageReady: false });
  expect(await screen.findByRole('alert')).toHaveTextContent('密钥存储尚未就绪');
  expect(screen.getByRole('button', { name: '保存配置' })).toBeDisabled();
});

it('keeps the conflicting draft and secret if reload fails despite cached query data', async () => {
  const { api, user } = setup();
  await screen.findByText('Responses API');
  await user.clear(screen.getByLabelText('模型名称'));
  await user.type(screen.getByLabelText('模型名称'), 'unsaved-local');
  await user.type(screen.getByLabelText('API Key'), 'unsaved-private-key');
  api.save.mockRejectedValueOnce(new BackendApiError(409, 'revision_conflict', 'changed'));
  await user.click(screen.getByRole('button', { name: '保存配置' }));
  await screen.findByRole('alert');
  api.get.mockRejectedValueOnce(new Error('offline'));
  onlineManager.setOnline(false);
  await user.click(screen.getByRole('button', { name: '重新加载当前配置' }));
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByRole('button', { name: '重新加载当前配置' })).toBeEnabled());
  expect(screen.getByLabelText('模型名称')).toHaveValue('unsaved-local');
  expect(screen.getByLabelText('API Key')).toHaveValue('unsaved-private-key');
  expect(screen.getByRole('alert')).toHaveTextContent('当前输入');
  onlineManager.setOnline(true);
  api.get.mockResolvedValueOnce({ ...personal, revision: 6, modelName: 'latest' });
  await user.click(screen.getByRole('button', { name: '重新加载当前配置' }));
  await waitFor(() => expect(screen.getByLabelText('模型名称')).toHaveValue('latest'));
  expect(screen.getByLabelText('API Key')).toHaveValue('');
});
