import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PersonalAgentSettings } from '../../../../../src/features/personal-agent/settings/agent-settings-page';

const mockApi = vi.hoisted(() => ({
  memories: vi.fn(),
  memorySettings: vi.fn(),
  embeddingSettings: vi.fn(),
  approvalSettings: vi.fn(),
  updateApprovalSettings: vi.fn(),
  setMemorySettings: vi.fn(),
  correctMemory: vi.fn(),
  revokeMemory: vi.fn(),
  clearMemories: vi.fn(),
}));

const mockExecutionApi = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
}));

const mockSkillsApi = vi.hoisted(() => ({
  list: vi.fn(),
  setEnabled: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('../../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('../../../../../src/features/auth/account-scope', () => ({ useAccountId: () => 'owner-1' }));
vi.mock('../../../../../src/features/personal-agent/personal-agent-api', () => ({
  createPersonalAgentApi: () => mockApi,
}));
vi.mock('../../../../../src/features/personal-agent/settings/execution-settings-api', () => ({
  createExecutionSettingsApi: () => mockExecutionApi,
}));
vi.mock('../../../../../src/features/personal-agent/skills/agent-skills-api', () => ({
  agentSkillsQueryKey: ['agent-skills'],
  createAgentSkillsApi: () => mockSkillsApi,
}));

function renderPage(props: { tab?: 'memory' | 'skills' | 'execution'; onNavigateCategory?: (slug: string) => void } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PersonalAgentSettings
        tab={props.tab}
        onNavigateCategory={props.onNavigateCategory as never}
      />
    </QueryClientProvider>,
  );
}

describe('PersonalAgentSettings 3-tab layout & memory search', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    mockApi.memories.mockResolvedValue([
      {
        id: 'm1',
        content: '写周报时先列风险与阻塞项',
        scope: '周报写作',
        revision: 1,
        sourceConversationId: null,
        sourceTaskId: null,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
        revokedAt: null,
      },
      {
        id: 'm2',
        content: '代码评审默认使用简体中文',
        scope: '代码评审',
        revision: 1,
        sourceConversationId: null,
        sourceTaskId: null,
        createdAt: '2026-12-02T00:00:00Z',
        updatedAt: '2026-12-02T00:00:00Z',
        revokedAt: null,
      },
    ]);
    mockApi.memorySettings.mockResolvedValue({ enabled: true, revision: 1 });
    mockApi.embeddingSettings.mockResolvedValue({
      enabled: true,
      providerId: '22222222-2222-4222-8222-222222222222',
      providerName: 'Gemini',
      providerApiStyle: 'gemini',
      providerAvailable: true,
      modelName: 'gemini-embedding-001',
      dimensions: 1536,
      revision: 2,
      status: {
        state: 'ready',
        indexedMemories: 2,
        totalMemories: 2,
        indexedEpisodes: 8,
        totalEpisodes: 8,
        activeDimensions: 1536,
        lastErrorCode: null,
      },
    });
    mockApi.approvalSettings.mockResolvedValue({ defaultMode: 'default', revision: 1 });
    mockExecutionApi.get.mockResolvedValue({
      revision: 1,
      requested: { activeMillis: 300000, modelRequests: 25, toolCalls: 40, outputTokens: 65536 },
      effective: { activeMillis: 300000, modelRequests: 25, toolCalls: 40, outputTokens: 65536 },
      deploymentBounds: { activeMillis: 1800000, modelRequests: 100, toolCalls: 200, outputTokens: 200000 },
      limitedFields: [],
    });
    mockSkillsApi.list.mockResolvedValue([]);
  });

  it('renders 3 real tabs and displays only the active tab panel on switch', async () => {
    const user = userEvent.setup();
    renderPage();

    const tablist = screen.getByRole('tablist');
    expect(tablist).toBeVisible();
    const memoryTab = screen.getByRole('tab', { name: '长期记忆' });
    const skillsTab = screen.getByRole('tab', { name: '技能' });
    const executionTab = screen.getByRole('tab', { name: '执行与安全' });

    expect(memoryTab).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('写周报时先列风险与阻塞项')).toBeVisible();
    expect(screen.queryByRole('button', { name: '新建技能' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: '默认审批策略' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: '执行限制' })).not.toBeInTheDocument();

    await user.click(skillsTab);
    expect(skillsTab).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('button', { name: '新建技能' })).toBeVisible();
    expect(screen.queryByRole('group', { name: '长期记忆' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: '执行限制' })).not.toBeInTheDocument();

    await user.click(executionTab);
    expect(executionTab).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('group', { name: '默认审批策略' })).toBeVisible();
    expect(screen.getByRole('group', { name: '执行限制' })).toBeVisible();
    expect(screen.queryByRole('group', { name: '长期记忆' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '新建技能' })).not.toBeInTheDocument();
  });

  it('shows read-only semantic retrieval status in long-term memory and jumps to models category', async () => {
    const onNavigateCategory = vi.fn();
    renderPage({ onNavigateCategory });

    expect(await screen.findByText(/已启用 · Gemini · gemini-embedding-001 · 已索引 2\/2/)).toBeVisible();
    const jumpButton = screen.getByRole('button', { name: /前往模型服务/ });
    fireEvent.click(jumpButton);
    expect(onNavigateCategory).toHaveBeenCalledWith('models');
  });

  it('filters memory items locally in real time and shows X / 500 quota counter', async () => {
    renderPage();

    expect(await screen.findByText('2 / 500 条')).toBeVisible();
    expect(screen.getByText('写周报时先列风险与阻塞项')).toBeVisible();
    expect(screen.getByText('代码评审默认使用简体中文')).toBeVisible();

    const searchInput = screen.getByRole('searchbox', { name: '搜索记忆' });
    fireEvent.change(searchInput, { target: { value: '周报' } });

    expect(screen.getByText('筛选结果 1 / 总计 2 / 500 条')).toBeVisible();
    expect(screen.getByText('写周报时先列风险与阻塞项')).toBeVisible();
    expect(screen.queryByText('代码评审默认使用简体中文')).not.toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: '完全不存在的关键词' } });
    expect(screen.getByText('筛选结果 0 / 总计 2 / 500 条')).toBeVisible();
    expect(screen.getByText('未找到匹配的记忆')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '清空搜索' }));
    await waitFor(() => expect(screen.getByText('2 / 500 条')).toBeVisible());
    expect(screen.getByText('代码评审默认使用简体中文')).toBeVisible();
  });
});
