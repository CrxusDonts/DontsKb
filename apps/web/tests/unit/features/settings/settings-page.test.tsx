import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Settings } from '../../../../src/features/settings/settings-form';
import { SettingsPage } from '../../../../src/features/settings/settings-page';

// Deferred Agent settings remain covered in their explicit capability fixture.
vi.mock('../../../../src/app/capabilities', () => ({
  backendCapabilities: { agent: true },
  legacyAgentEnabled: true,
  personalAgentEnabled: () => false,
}));
const api = vi.hoisted(() => ({ GET: vi.fn(), PUT: vi.fn(), POST: vi.fn() }));
const confirmAction = vi.hoisted(() => vi.fn());
vi.mock('../../../../src/app/providers', () => ({ useApiClient: () => api, useBackendClient: () => api }));
vi.mock('../../../../src/ui/confirm-action', () => ({ confirmAction }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
  useBlocker: () => undefined,
  useNavigate: () => vi.fn(),
}));

vi.mock('../../../../src/features/workspace/workspace-shell', () => ({
  WorkspaceShell: ({ editor }: { editor: React.ReactNode }) => editor,
}));

const saved: Settings = {
  encryptionAvailable: true,
  updatedAt: null,
  connections: [
    {
      id: 'connection',
      name: '示例服务',
      baseUrl: 'https://example.com',
      protocol: 'responses',
      enabled: true,
      apiKeyConfigured: true,
      models: [
        {
          id: 'model',
          name: '示例模型',
          enabled: true,
          supportsImages: true,
          supportsReasoning: false,
          contextWindow: 32768,
          maxOutputTokens: 4096,
        },
      ],
    },
  ],
  defaultModelId: 'model',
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

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SettingsPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  api.GET.mockReset().mockResolvedValue({ data: saved });
  api.PUT.mockReset();
  api.POST.mockReset();
  confirmAction.mockReset().mockResolvedValue(false);
});

it('groups settings into four primary sections and keeps AI drafts while switching secondary tabs', async () => {
  renderPage();

  expect(await screen.findByLabelText('正文宽度预览：标准')).toBeVisible();
  const primaryNavigation = screen.getByRole('navigation', { name: '设置分类' });
  expect(primaryNavigation).toHaveTextContent('通用AI 与助手数据管理连接与授权');
  expect(primaryNavigation).not.toHaveTextContent('模型连接');
  expect(primaryNavigation).not.toHaveTextContent('观测');

  fireEvent.click(screen.getByRole('button', { name: 'AI 与助手' }));
  expect(screen.getByRole('tablist', { name: 'AI 与助手分类' })).toHaveTextContent('模型管理网络搜索运行诊断');
  expect(screen.getByRole('combobox', { name: '默认模型' })).toHaveValue('示例模型');
  expect(screen.getByText('示例服务')).toBeVisible();
  expect(screen.getByText('https://example.com')).toBeVisible();
  expect(screen.getAllByText('已启用').length).toBeGreaterThan(0);
  expect(screen.getByText('连接配置').closest('details')).not.toHaveAttribute('open');
  fireEvent.click(screen.getByText('连接配置'));
  fireEvent.click(screen.getByRole('button', { name: '移除连接及模型' }));
  expect(confirmAction).toHaveBeenCalledWith(
    '将移除连接“示例服务”及其全部模型。',
    expect.objectContaining({ title: '移除连接？', confirmLabel: '移除连接及模型' }),
  );
  expect(screen.getByText('示例服务')).toBeVisible();

  fireEvent.click(screen.getByRole('tab', { name: '网络搜索' }));
  const maxResults = screen.getByRole('spinbutton', { name: '最多结果数' });
  fireEvent.change(maxResults, { target: { value: '6' } });
  fireEvent.click(screen.getByRole('tab', { name: '运行诊断' }));
  fireEvent.click(screen.getByRole('tab', { name: '网络搜索' }));
  expect(screen.getByRole('spinbutton', { name: '最多结果数' })).toHaveValue(6);
  expect(screen.getByRole('button', { name: '保存更改' })).toBeEnabled();
});

it('discards service drafts across categories without submitting or changing saved credentials', async () => {
  renderPage();
  await screen.findByLabelText('正文宽度预览：标准');
  fireEvent.click(screen.getByRole('button', { name: 'AI 与助手' }));
  fireEvent.click(screen.getByText('连接配置'));
  fireEvent.change(screen.getByLabelText('连接名称'), { target: { value: '待保存连接' } });
  fireEvent.click(screen.getByRole('button', { name: '清除API Key' }));
  fireEvent.click(screen.getByRole('tab', { name: '网络搜索' }));
  fireEvent.change(screen.getByRole('spinbutton', { name: '最多结果数' }), { target: { value: '8' } });
  fireEvent.click(screen.getByRole('button', { name: '通用' }));
  expect(screen.getByRole('button', { name: '取消更改' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: '取消更改' }));
  fireEvent.click(screen.getByRole('button', { name: 'AI 与助手' }));
  expect(screen.getByRole('spinbutton', { name: '最多结果数' })).toHaveValue(5);
  fireEvent.click(screen.getByRole('tab', { name: '模型管理' }));
  fireEvent.click(screen.getByText('连接配置'));
  expect(screen.getByLabelText('连接名称')).toHaveValue('示例服务');
  expect(screen.getByLabelText('API Key · 已配置')).toHaveValue('');
  expect(screen.getByRole('button', { name: '保存更改' })).toBeDisabled();
  expect(api.PUT).not.toHaveBeenCalled();
});

it('routes validation errors to the matching AI secondary tab', async () => {
  renderPage();
  await screen.findByLabelText('正文宽度预览：标准');

  fireEvent.click(screen.getByRole('button', { name: 'AI 与助手' }));
  fireEvent.click(screen.getByRole('tab', { name: '网络搜索' }));
  fireEvent.change(screen.getByRole('spinbutton', { name: '最多结果数' }), { target: { value: '0' } });
  fireEvent.click(screen.getByRole('tab', { name: '模型管理' }));
  fireEvent.click(screen.getByRole('button', { name: '保存更改' }));

  expect(screen.getByRole('tab', { name: '网络搜索' })).toHaveAttribute('aria-selected', 'true');
  const invalidField = screen.getByRole('spinbutton', { name: '最多结果数' });
  expect(screen.getByText('结果数须为 1–20 的整数')).toBeVisible();
  expect(invalidField).toHaveFocus();
  expect(screen.getByText('请修正标出的字段后保存。')).toBeVisible();
  expect(api.PUT).not.toHaveBeenCalled();
});

it('applies reading width immediately and saves content capture only after explicit confirmation', async () => {
  api.PUT.mockResolvedValue({ data: { ...saved, langfuse: { ...saved.langfuse, captureContent: true } } });
  renderPage();

  expect(await screen.findByLabelText('正文宽度预览：标准')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '宽版' }));
  expect(screen.getByLabelText('正文宽度预览：宽版')).toBeVisible();
  expect(localStorage.getItem('dontskb:reading-width')).toBe('wide');
  fireEvent.click(screen.getByRole('button', { name: 'AI 与助手' }));
  fireEvent.click(screen.getByRole('tab', { name: '运行诊断' }));
  const toggle = await screen.findByRole('checkbox', { name: '记录输入输出' });
  expect(toggle).not.toBeChecked();
  expect(toggle).toHaveAccessibleDescription(/上传到 Langfuse Cloud/);
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole('button', { name: '保存更改' }));
  await waitFor(() => expect(screen.getByText('设置已保存')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: '数据管理' }));
  expect(screen.queryByText('设置已保存')).not.toBeInTheDocument();
  expect(api.PUT).toHaveBeenCalledWith(
    '/api/v1/settings',
    expect.objectContaining({
      body: expect.objectContaining({ langfuse: expect.objectContaining({ captureContent: true }) }),
    }),
  );
});

it('offers the submitted diagnostic ID without claiming cloud receipt', async () => {
  api.POST.mockResolvedValue({ data: { checkedAt: '2026-09-10T00:00:00Z', traceId: 'diagnostic-trace' } });
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  renderPage();

  await screen.findByLabelText('正文宽度预览：标准');
  fireEvent.click(screen.getByRole('button', { name: 'AI 与助手' }));
  fireEvent.click(screen.getByRole('tab', { name: '运行诊断' }));
  fireEvent.click(await screen.findByRole('button', { name: '发送无正文诊断' }));
  expect(await screen.findByText(/诊断已提交，请在 Langfuse 中确认/)).toBeInTheDocument();
  expect(screen.getByText(/diagnostic-trace/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '复制诊断 ID' }));
  expect(writeText).toHaveBeenLastCalledWith('diagnostic-trace');
  fireEvent.click(screen.getByRole('checkbox', { name: '记录输入输出' }));
  expect(screen.queryByRole('button', { name: '复制诊断 ID' })).not.toBeInTheDocument();
});

it('keeps the reading font on this device without submitting server settings', async () => {
  renderPage();
  await screen.findByLabelText('正文宽度预览：标准');
  fireEvent.click(screen.getByRole('button', { name: '衬线' }));
  expect(localStorage.getItem('dontskb:reading-font')).toBe('serif');
  expect(screen.getByLabelText('正文字体预览')).toHaveAttribute('data-reading-font', 'serif');
  expect(api.PUT).not.toHaveBeenCalled();
});

it('explains missing saved credentials beside disabled catalog, model and diagnostic actions', async () => {
  api.GET.mockResolvedValue({
    data: {
      ...saved,
      connections: [{ ...saved.connections[0], apiKeyConfigured: false }],
      langfuse: { ...saved.langfuse, secretKeyConfigured: false },
    },
  });
  renderPage();
  await screen.findByLabelText('正文宽度预览：标准');
  fireEvent.click(screen.getByRole('button', { name: 'AI 与助手' }));
  const catalog = screen.getByRole('button', { name: '读取模型目录' });
  expect(catalog).toBeDisabled();
  expect(catalog).toHaveAccessibleDescription('请在连接配置中填写 API Key 并保存，再读取目录或测试模型。');
  fireEvent.click(screen.getByText('示例模型', { selector: 'summary strong' }));
  expect(screen.getByRole('button', { name: '测试模型（2 次请求）' })).toHaveAccessibleDescription(
    '请在连接配置中填写 API Key 并保存，再读取目录或测试模型。',
  );
  fireEvent.click(screen.getByRole('tab', { name: '运行诊断' }));
  const diagnostic = screen.getByRole('button', { name: '发送无正文诊断' });
  expect(diagnostic).toBeDisabled();
  expect(diagnostic).toHaveAccessibleDescription('请填写 Public Key 和 Secret Key 并保存，再发送诊断。');
});
