import { BackendApiError } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type {
  AgentEmbeddingApi,
  AgentEmbeddingSettings,
} from '../../../../src/features/personal-agent/personal-agent-api';
import { ModelEmbeddingRow } from '../../../../src/features/settings/model-embedding-row';
import { ModelProfilesPanel } from '../../../../src/features/settings/model-profiles';
import type { AgentModelProvider, ModelProfilesApi } from '../../../../src/features/settings/model-profiles-api';

const openRouterProvider: AgentModelProvider = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'OpenRouter',
  apiStyle: 'responses',
  baseUrl: 'https://openrouter.ai/api/v1',
  hasApiKey: true,
  revision: 1,
  useProxy: false,
  archived: false,
};

const geminiProvider: AgentModelProvider = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Gemini',
  apiStyle: 'gemini',
  baseUrl: 'https://generativelanguage.googleapis.com',
  hasApiKey: true,
  revision: 2,
  useProxy: true,
  archived: false,
};

const archivedProvider: AgentModelProvider = {
  id: '33333333-3333-4333-8333-333333333333',
  name: '已归档服务商',
  apiStyle: 'responses',
  baseUrl: 'https://archived.example.com/v1',
  hasApiKey: true,
  revision: 1,
  useProxy: false,
  archived: true,
};

const disabledSettings: AgentEmbeddingSettings = {
  enabled: false,
  providerId: null,
  providerName: null,
  providerApiStyle: null,
  providerAvailable: false,
  modelName: null,
  dimensions: null,
  revision: 1,
  status: {
    state: 'disabled',
    indexedMemories: 0,
    totalMemories: 12,
    indexedEpisodes: 0,
    totalEpisodes: 30,
    activeDimensions: null,
    lastErrorCode: null,
  },
};

function renderRow(options: {
  providers?: AgentModelProvider[];
  api?: Partial<AgentEmbeddingApi>;
  onActiveProviderChange?: (providerId: string | null) => void;
  onAddProvider?: () => void;
}) {
  const api: AgentEmbeddingApi = {
    embeddingSettings: vi.fn().mockResolvedValue(disabledSettings),
    updateEmbeddingSettings: vi.fn(),
    testEmbeddingSettings: vi.fn(),
    ...options.api,
  };
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <ModelEmbeddingRow
        api={api}
        providers={options.providers ?? [openRouterProvider, geminiProvider, archivedProvider]}
        onActiveProviderChange={options.onActiveProviderChange}
        onAddProvider={options.onAddProvider}
      />
    </QueryClientProvider>,
  );
  return { ...view, api };
}

describe('ModelEmbeddingRow', () => {
  it('lists only non-archived providers, adapts model placeholder, tests without API key, and saves cleanly', async () => {
    const savedReady: AgentEmbeddingSettings = {
      enabled: true,
      providerId: geminiProvider.id,
      providerName: geminiProvider.name,
      providerApiStyle: 'gemini',
      providerAvailable: true,
      modelName: 'gemini-embedding-001',
      dimensions: 1536,
      revision: 2,
      status: {
        state: 'indexing',
        indexedMemories: 4,
        totalMemories: 12,
        indexedEpisodes: 10,
        totalEpisodes: 30,
        activeDimensions: 1536,
        lastErrorCode: null,
      },
    };
    const onActiveProviderChange = vi.fn();
    const { api } = renderRow({
      api: {
        testEmbeddingSettings: vi.fn().mockResolvedValue({
          ok: true,
          dimensions: 1536,
          latencyMs: 142,
          errorCode: null,
        }),
        updateEmbeddingSettings: vi.fn().mockResolvedValue(savedReady),
      },
      onActiveProviderChange,
    });

    const providerSelect = (await screen.findByLabelText('服务商')) as HTMLSelectElement;
    const optionLabels = Array.from(providerSelect.options).map(option => option.text);
    expect(optionLabels).toContain('OpenRouter · Responses');
    expect(optionLabels).toContain('Gemini · Gemini');
    expect(optionLabels.join(' ')).not.toContain('已归档服务商');

    // No redundant credential/endpoint/proxy inputs.
    expect(screen.queryByLabelText(/API Key/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/基础地址/)).not.toBeInTheDocument();

    const modelInput = screen.getByLabelText('向量模型');
    fireEvent.change(providerSelect, { target: { value: openRouterProvider.id } });
    expect(modelInput).toHaveAttribute('placeholder', 'openai/text-embedding-3-small');

    fireEvent.change(providerSelect, { target: { value: geminiProvider.id } });
    expect(modelInput).toHaveAttribute('placeholder', 'gemini-embedding-001');

    fireEvent.change(modelInput, { target: { value: 'gemini-embedding-001' } });
    fireEvent.change(screen.getByLabelText('输出维度（可选）'), { target: { value: '1536' } });

    fireEvent.click(screen.getByRole('button', { name: '测试连接' }));
    await waitFor(() =>
      expect(api.testEmbeddingSettings).toHaveBeenCalledWith({
        providerId: geminiProvider.id,
        modelName: 'gemini-embedding-001',
        dimensions: 1536,
      }),
    );
    expect(await screen.findByText(/1536/)).toBeVisible();
    expect(screen.getByText(/142\s*ms/)).toBeVisible();

    fireEvent.click(screen.getByRole('switch', { name: '启用语义检索' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() =>
      expect(api.updateEmbeddingSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          operationId: expect.any(String),
          baseRevision: 1,
          enabled: true,
          providerId: geminiProvider.id,
          modelName: 'gemini-embedding-001',
          dimensions: 1536,
        }),
      ),
    );
    expect(onActiveProviderChange).toHaveBeenLastCalledWith(geminiProvider.id);
    expect(await screen.findByText('后台索引中')).toBeVisible();
    expect(screen.getByText(/记忆 4\/12 · 历史任务 10\/30 · 1536 维/)).toBeVisible();
  });

  it('maps error codes safely on connection test failure', async () => {
    renderRow({
      api: {
        testEmbeddingSettings: vi.fn().mockResolvedValue({
          ok: false,
          dimensions: null,
          latencyMs: 88,
          errorCode: 'auth_failed',
        }),
      },
    });

    fireEvent.change(await screen.findByLabelText('服务商'), { target: { value: openRouterProvider.id } });
    fireEvent.change(screen.getByLabelText('向量模型'), { target: { value: 'openai/text-embedding-3-small' } });
    fireEvent.click(screen.getByRole('button', { name: '测试连接' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/鉴权失败/);
  });

  it('preserves user draft and offers reload on 409 revision conflict', async () => {
    const serverLatest: AgentEmbeddingSettings = {
      enabled: true,
      providerId: openRouterProvider.id,
      providerName: openRouterProvider.name,
      providerApiStyle: 'responses',
      providerAvailable: true,
      modelName: 'openai/text-embedding-3-large',
      dimensions: 1024,
      revision: 3,
      status: {
        state: 'ready',
        indexedMemories: 12,
        totalMemories: 12,
        indexedEpisodes: 30,
        totalEpisodes: 30,
        activeDimensions: 1024,
        lastErrorCode: null,
      },
    };
    const embeddingSettings = vi.fn().mockResolvedValueOnce(disabledSettings).mockResolvedValueOnce(serverLatest);
    const updateEmbeddingSettings = vi
      .fn()
      .mockRejectedValueOnce(new BackendApiError(409, 'revision_conflict', 'stale'));

    renderRow({
      api: { embeddingSettings, updateEmbeddingSettings },
    });

    fireEvent.change(await screen.findByLabelText('服务商'), { target: { value: geminiProvider.id } });
    fireEvent.change(screen.getByLabelText('向量模型'), { target: { value: 'gemini-embedding-001' } });
    fireEvent.click(screen.getByRole('switch', { name: '启用语义检索' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/草稿已保留/);
    // Draft values remain intact in inputs.
    expect(screen.getByLabelText('服务商')).toHaveValue(geminiProvider.id);
    expect(screen.getByLabelText('向量模型')).toHaveValue('gemini-embedding-001');
    expect(screen.getByRole('switch', { name: '启用语义检索' })).toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: '重新加载配置' }));
    await waitFor(() => expect(screen.getByLabelText('向量模型')).toHaveValue('openai/text-embedding-3-large'));
    expect(screen.getByLabelText('服务商')).toHaveValue(openRouterProvider.id);
    expect(screen.getByLabelText('输出维度（可选）')).toHaveValue(1024);
  });

  it('shows quiet guidance to add a provider when no active providers exist', async () => {
    const onAddProvider = vi.fn();
    renderRow({ providers: [archivedProvider], onAddProvider });
    expect(await screen.findByText(/暂无可用服务商/)).toBeVisible();
    expect(screen.queryByLabelText('服务商')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '添加服务商' }));
    expect(onAddProvider).toHaveBeenCalledOnce();
  });

  it('validates dimensions range 64..4000 and blocks invalid submission', async () => {
    renderRow({});
    fireEvent.change(await screen.findByLabelText('服务商'), { target: { value: openRouterProvider.id } });
    fireEvent.change(screen.getByLabelText('向量模型'), { target: { value: 'openai/text-embedding-3-small' } });
    fireEvent.change(screen.getByLabelText('输出维度（可选）'), { target: { value: '32' } });

    expect(screen.getByRole('alert')).toHaveTextContent(/64 到 4000/);
    expect(screen.getByRole('button', { name: '测试连接' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  });

  it('badges the active embedding provider in ModelProfilesPanel and disables archiving while in use', async () => {
    const enabledGemini: AgentEmbeddingSettings = {
      enabled: true,
      providerId: geminiProvider.id,
      providerName: geminiProvider.name,
      providerApiStyle: 'gemini',
      providerAvailable: true,
      modelName: 'gemini-embedding-001',
      dimensions: null,
      revision: 2,
      status: {
        state: 'ready',
        indexedMemories: 5,
        totalMemories: 5,
        indexedEpisodes: 10,
        totalEpisodes: 10,
        activeDimensions: 3072,
        lastErrorCode: null,
      },
    };
    const profilesApi = {
      list: vi.fn().mockResolvedValue({
        revision: 3,
        defaultSource: null,
        defaultProfileId: null,
        items: [],
        nextCursor: null,
      }),
      listProviders: vi.fn().mockResolvedValue({
        revision: 3,
        items: [openRouterProvider, geminiProvider],
      }),
      createProvider: vi.fn(),
      updateProvider: vi.fn(),
      archiveProvider: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      selectDefault: vi.fn(),
      archive: vi.fn(),
    } as unknown as ModelProfilesApi;
    const embeddingApi: AgentEmbeddingApi = {
      embeddingSettings: vi.fn().mockResolvedValue(disabledSettings),
      updateEmbeddingSettings: vi
        .fn()
        .mockResolvedValueOnce(enabledGemini)
        .mockResolvedValueOnce({
          ...disabledSettings,
          revision: 3,
        }),
      testEmbeddingSettings: vi.fn(),
    };

    render(
      <QueryClientProvider client={new QueryClient()}>
        <ModelProfilesPanel api={profilesApi} embeddingApi={embeddingApi} />
      </QueryClientProvider>,
    );

    const geminiGroup = await screen.findByRole('group', {
      name: `${geminiProvider.name} · ${geminiProvider.baseUrl}`,
    });
    expect(within(geminiGroup).queryByText('向量检索使用中')).not.toBeInTheDocument();
    expect(within(geminiGroup).getByRole('button', { name: '移除服务商 Gemini' })).toBeEnabled();

    fireEvent.change(await screen.findByLabelText('服务商'), { target: { value: geminiProvider.id } });
    fireEvent.change(screen.getByLabelText('向量模型'), { target: { value: 'gemini-embedding-001' } });
    fireEvent.click(screen.getByRole('switch', { name: '启用语义检索' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(await within(geminiGroup).findByText('向量检索使用中')).toBeVisible();
    expect(within(geminiGroup).getByRole('button', { name: '移除服务商 Gemini' })).toBeDisabled();

    fireEvent.click(screen.getByRole('switch', { name: '启用语义检索' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => expect(within(geminiGroup).queryByText('向量检索使用中')).not.toBeInTheDocument());
    expect(within(geminiGroup).getByRole('button', { name: '移除服务商 Gemini' })).toBeEnabled();
  });
});
