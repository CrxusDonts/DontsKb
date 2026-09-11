import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import type { Settings } from '../../../../src/features/settings/settings-form';
import { SettingsPage } from '../../../../src/features/settings/settings-page';
const api = vi.hoisted(() => ({ GET: vi.fn(), PUT: vi.fn(), POST: vi.fn() }));
vi.mock('../../../../src/app/providers', () => ({ useApiClient: () => api }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
  useBlocker: () => undefined,
}));
it('keeps content capture off until explicitly enabled and saves the existing setting', async () => {
  const saved: Settings = {
    encryptionAvailable: true,
    updatedAt: null,
    connections: [],
    defaultModelId: null,
    tavily: {
      enabled: false,
      apiKeyConfigured: false,
      searchDepth: 'basic',
      maxResults: 5,
      includeDomains: [],
      excludeDomains: [],
    },
    langfuse: {
      enabled: true,
      baseUrl: 'https://jp.cloud.langfuse.com',
      publicKeyConfigured: true,
      secretKeyConfigured: true,
      captureContent: false,
    },
  };
  api.GET.mockResolvedValue({ data: saved });
  api.PUT.mockResolvedValue({ data: { ...saved, langfuse: { ...saved.langfuse, captureContent: true } } });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SettingsPage />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: '观测' }));
  const toggle = await screen.findByRole('checkbox', { name: '记录输入输出' });
  expect(toggle).not.toBeChecked();
  expect(toggle).toHaveAccessibleDescription(/上传到 Langfuse Cloud/);
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole('button', { name: '保存更改' }));
  await waitFor(() => expect(screen.getByText('设置已保存')).toBeInTheDocument());
  expect(api.PUT).toHaveBeenCalledWith(
    '/api/v1/settings',
    expect.objectContaining({
      body: expect.objectContaining({ langfuse: expect.objectContaining({ captureContent: true }) }),
    }),
  );
});

it('offers the submitted diagnostic ID without claiming cloud receipt', async () => {
  const saved: Settings = {
    encryptionAvailable: true,
    updatedAt: null,
    connections: [],
    defaultModelId: null,
    tavily: {
      enabled: false,
      apiKeyConfigured: false,
      searchDepth: 'basic',
      maxResults: 5,
      includeDomains: [],
      excludeDomains: [],
    },
    langfuse: {
      enabled: true,
      baseUrl: 'https://jp.cloud.langfuse.com',
      publicKeyConfigured: true,
      secretKeyConfigured: true,
      captureContent: false,
    },
  };
  api.GET.mockResolvedValue({ data: saved });
  api.POST.mockResolvedValue({ data: { checkedAt: '2026-09-10T00:00:00Z', traceId: 'diagnostic-trace' } });
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SettingsPage />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: '观测' }));
  fireEvent.click(await screen.findByRole('button', { name: '发送无正文诊断' }));
  expect(await screen.findByText(/诊断已提交，请在 Langfuse 中确认/)).toBeInTheDocument();
  expect(screen.getByText(/diagnostic-trace/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '复制诊断 ID' }));
  expect(writeText).toHaveBeenLastCalledWith('diagnostic-trace');
  fireEvent.click(screen.getByRole('checkbox', { name: '记录输入输出' }));
  expect(screen.queryByRole('button', { name: '复制诊断 ID' })).not.toBeInTheDocument();
});
