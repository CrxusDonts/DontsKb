import type { BackendComponents } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { PersonalAgentApi } from '../../../../../src/features/personal-agent/personal-agent-api';
import { ProposalViewer } from '../../../../../src/features/personal-agent/proposals/proposal-controller';

vi.mock('../../../../../src/features/auth/account-scope', () => ({ useAccountId: () => 'owner' }));
vi.mock('../../../../../src/platform/runtime', () => ({
  getPlatform: () => ({ apiOrigin: 'http://local', storage: globalThis.localStorage, fetch: globalThis.fetch }),
}));

type Proposal = BackendComponents['schemas']['AgentProposal'];
type ProposalDetail = BackendComponents['schemas']['AgentProposalDetail'];
type UserInputDetail = BackendComponents['schemas']['AgentUserInputDetail'];

const baseProposal: Proposal = {
  id: 'p-ask-1',
  taskId: 't-1',
  kind: 'user_input',
  targetId: 'p-ask-1',
  baseRevision: 0,
  goalRevision: 1,
  summary: '向用户确认：输出偏好设置',
  digest: 'b'.repeat(64),
  status: 'pending',
  expiresAt: '2099-01-01T00:00:00Z',
};

const baseUserInput: UserInputDetail = {
  title: '输出偏好设置',
  context: '在继续整理知识库前，先确认目标形态与重点方向。',
  questions: [
    {
      id: 'q1',
      prompt: '你希望产出什么形式？',
      selectionMode: 'single',
      required: true,
      allowCustomInput: true,
      customInputPlaceholder: '可补充具体篇幅或结构要求',
      options: [
        { id: 'doc', label: '完整文档', description: '适合长期沉淀', recommended: true },
        { id: 'summary', label: '精简摘要', description: '适合快速浏览', recommended: false },
      ],
    },
    {
      id: 'q2',
      prompt: '重点关注哪些方面？',
      selectionMode: 'multiple',
      required: false,
      allowCustomInput: false,
      customInputPlaceholder: null,
      options: [
        { id: 'arch', label: '系统架构', description: null, recommended: false },
        { id: 'perf', label: '性能优化', description: null, recommended: false },
      ],
    },
  ],
  response: null,
};

function mountViewer(overrides?: {
  proposal?: Proposal;
  userInput?: UserInputDetail;
  respondImpl?: PersonalAgentApi['respond'];
  decideImpl?: PersonalAgentApi['decide'];
}) {
  const proposal = overrides?.proposal ?? baseProposal;
  const userInput = overrides?.userInput ?? baseUserInput;
  const detail: ProposalDetail = {
    proposal,
    beforeTitle: userInput.title,
    beforeMarkdown: '',
    afterTitle: null,
    afterMarkdown: '',
    beforeContent: null,
    afterContent: null,
    changedBlockIds: [],
    warnings: [],
    artifacts: [],
    userInput,
  };
  const api = {
    proposal: vi.fn().mockResolvedValue(detail),
    respond:
      overrides?.respondImpl ??
      vi.fn().mockResolvedValue({
        ...proposal,
        status: 'applied',
        receipt: {
          action: 'user_input',
          targetId: proposal.id,
          operationId: 'op-1',
          revision: 1,
          resultHash: 'hash',
          changedBlockIds: [],
        },
      }),
    decide:
      overrides?.decideImpl ??
      vi.fn().mockResolvedValue({
        ...proposal,
        status: 'rejected',
      }),
  };
  const refresh = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <ProposalViewer
        proposal={proposal}
        presentation="inline"
        api={api as unknown as PersonalAgentApi}
        scope="owner"
        close={vi.fn()}
        refresh={refresh}
      />
    </QueryClientProvider>,
  );
  return { api, refresh, detail, unmount: view.unmount };
}

beforeEach(() => {
  localStorage.clear();
});

it('defaults multi-question ASK cards to focused step view, validates required questions, navigates steps with inline custom input, and shows resolved summary', async () => {
  const user = userEvent.setup();
  const { api, refresh } = mountViewer();

  await screen.findByText('你希望产出什么形式？');
  expect(screen.getByText('需要你的确认')).toHaveClass('text-kb-accent');
  expect(screen.getByText('第 1 / 2 题')).toBeVisible();
  expect(screen.getByText('推荐')).toBeInTheDocument();
  expect(screen.queryByText('重点关注哪些方面？')).not.toBeInTheDocument();

  // Advancing before answering required Q1 shows validation alert
  await user.click(screen.getByRole('button', { name: /下一题/ }));
  expect(screen.getByRole('alert')).toHaveTextContent('第 1 题');
  expect(api.respond).not.toHaveBeenCalled();

  // Single-select choice + collapsible custom input trigger -> smooth expand
  await user.click(screen.getByRole('radio', { name: /完整文档/ }));
  const customRow = document.querySelector('[data-slot="ask-custom-input-row"]');
  expect(customRow).toBeInTheDocument();
  expect(screen.queryByLabelText('你希望产出什么形式？ 补充说明')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '补充其他说明…' }));
  const customInput = screen.getByLabelText('你希望产出什么形式？ 补充说明');
  expect(customInput).toHaveFocus();
  expect(customInput).toHaveAttribute('rows', '1');
  fireEvent.focus(customInput);
  fireEvent.change(customInput, { target: { value: '加上部署拓扑\n并附成本分析' } });
  expect(customInput).toHaveAttribute('rows', '2');

  // Move to Q2
  await user.click(screen.getByRole('button', { name: /下一题/ }));
  expect(screen.getByText('第 2 / 2 题')).toBeVisible();
  expect(screen.getByRole('group', { name: '重点关注哪些方面？' })).toBeVisible();
  expect(screen.queryByRole('radiogroup', { name: '你希望产出什么形式？' })).not.toBeInTheDocument();

  // Can step back with 上一题 and return via step dot
  await user.click(screen.getByRole('button', { name: /上一题/ }));
  expect(screen.getByText('第 1 / 2 题')).toBeVisible();
  await user.click(screen.getByRole('button', { name: '第 2 题' }));
  expect(screen.getByText('第 2 / 2 题')).toBeVisible();

  await user.click(screen.getByRole('checkbox', { name: /系统架构/ }));
  await user.click(screen.getByRole('checkbox', { name: /性能优化/ }));
  await user.click(screen.getByRole('button', { name: '提交回复并继续' }));

  await waitFor(() => expect(api.respond).toHaveBeenCalledTimes(1));
  expect(api.respond).toHaveBeenCalledWith(
    'p-ask-1',
    expect.stringMatching(/^[0-9a-f-]{36}$/i),
    baseProposal.digest,
    false,
    [
      { questionId: 'q1', selectedOptionIds: ['doc'], customText: '加上部署拓扑\n并附成本分析' },
      { questionId: 'q2', selectedOptionIds: ['arch', 'perf'], customText: null },
    ],
  );
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(screen.getByText('已回复')).toBeInTheDocument();
  expect(screen.getByText(/完整文档/)).toBeInTheDocument();
  expect(screen.getByText(/加上部署拓扑/)).toBeInTheDocument();
});

it('toggles between 展开全部 and 逐题作答 cleanly', async () => {
  const user = userEvent.setup();
  mountViewer();

  await screen.findByText('你希望产出什么形式？');
  expect(screen.queryByRole('group', { name: '重点关注哪些方面？' })).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: '展开全部' }));
  expect(screen.getByRole('radiogroup', { name: '你希望产出什么形式？' })).toBeVisible();
  expect(screen.getByRole('group', { name: '重点关注哪些方面？' })).toBeVisible();
  expect(screen.queryByText('第 1 / 2 题')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '提交回复并继续' })).toBeVisible();

  await user.click(screen.getByRole('button', { name: '逐题作答' }));
  expect(screen.getByText('第 1 / 2 题')).toBeVisible();
  expect(screen.queryByRole('group', { name: '重点关注哪些方面？' })).not.toBeInTheDocument();
});

it('supports 1-9 option toggle and Enter next/submit inside the card while ignoring text inputs and IME composition', async () => {
  const { api } = mountViewer();
  await screen.findByText('你希望产出什么形式？');

  const card = document.querySelector('[data-slot="ask-card"]') as HTMLElement;
  card.focus();

  // Composing keydown must be ignored
  fireEvent.keyDown(card, { key: '1', isComposing: true, keyCode: 229 });
  expect(screen.getByRole('radio', { name: /完整文档/ })).toHaveAttribute('aria-checked', 'false');

  // Typing inside inline custom input must NOT toggle option 1 or submit on Enter
  fireEvent.click(screen.getByRole('button', { name: '补充其他说明…' }));
  const customInput = screen.getByLabelText('你希望产出什么形式？ 补充说明');
  customInput.focus();
  fireEvent.keyDown(customInput, { key: '1' });
  fireEvent.keyDown(customInput, { key: 'Enter' });
  expect(screen.getByRole('radio', { name: /完整文档/ })).toHaveAttribute('aria-checked', 'false');
  expect(screen.getByText('第 1 / 2 题')).toBeVisible();

  // Focus back inside card: press '1' to select option 1, then 'Enter' to advance to Q2
  card.focus();
  fireEvent.keyDown(card, { key: '1' });
  expect(screen.getByRole('radio', { name: /完整文档/ })).toHaveAttribute('aria-checked', 'true');
  fireEvent.keyDown(card, { key: 'Enter' });
  expect(screen.getByText('第 2 / 2 题')).toBeVisible();

  // On Q2, press '2' to check 性能优化, then 'Enter' to submit
  fireEvent.keyDown(card, { key: '2' });
  expect(screen.getByRole('checkbox', { name: /性能优化/ })).toHaveAttribute('aria-checked', 'true');
  fireEvent.keyDown(card, { key: 'Enter' });

  await waitFor(() => expect(api.respond).toHaveBeenCalledTimes(1));
  expect(api.respond).toHaveBeenCalledWith(
    'p-ask-1',
    expect.stringMatching(/^[0-9a-f-]{36}$/i),
    baseProposal.digest,
    false,
    [
      { questionId: 'q1', selectedOptionIds: ['doc'], customText: null },
      { questionId: 'q2', selectedOptionIds: ['perf'], customText: null },
    ],
  );
});

it('allows skipping even when required questions exist and supports rejecting', async () => {
  const user = userEvent.setup();
  const { api } = mountViewer();

  await screen.findByText('你希望产出什么形式？');
  await user.click(screen.getByRole('button', { name: '跳过，由助手决定' }));

  await waitFor(() => expect(api.respond).toHaveBeenCalledTimes(1));
  expect(api.respond).toHaveBeenCalledWith(
    'p-ask-1',
    expect.stringMatching(/^[0-9a-f-]{36}$/i),
    baseProposal.digest,
    true,
    [],
  );
  await screen.findByText('已跳过确认，交由助手结合上下文自行决定。');
});

it('reuses the same operationId across retries with identical answers and rejects when cancelled', async () => {
  const user = userEvent.setup();
  const respondMock = vi
    .fn()
    .mockRejectedValueOnce(new Error('network blip'))
    .mockResolvedValueOnce({
      ...baseProposal,
      status: 'applied',
      receipt: {
        action: 'user_input',
        targetId: baseProposal.id,
        operationId: 'op-retry',
        revision: 1,
        resultHash: 'hash',
        changedBlockIds: [],
      },
    });
  const first = mountViewer({ respondImpl: respondMock });

  await screen.findByText('你希望产出什么形式？');
  await user.click(screen.getByRole('button', { name: '展开全部' }));
  await user.click(screen.getByRole('radio', { name: /完整文档/ }));
  await user.click(screen.getByRole('button', { name: '提交回复并继续' }));

  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('未能提交你的回复'));

  await user.click(screen.getByRole('button', { name: '提交回复并继续' }));
  await waitFor(() => expect(respondMock).toHaveBeenCalledTimes(2));
  expect(respondMock.mock.calls[0]![1]).toBe(respondMock.mock.calls[1]![1]);
  first.unmount();

  // Verify cancel works via separate reject flow on pending card
  localStorage.clear();
  const second = mountViewer({
    proposal: { ...baseProposal, id: 'p-ask-2', targetId: 'p-ask-2' },
  });
  await screen.findByText('你希望产出什么形式？');
  await user.click(screen.getByRole('button', { name: '取消任务' }));
  await waitFor(() => expect(second.api.decide).toHaveBeenCalledTimes(1));
  expect(second.api.decide).toHaveBeenCalledWith(
    'p-ask-2',
    'reject',
    expect.stringMatching(/^[0-9a-f-]{36}$/i),
    baseProposal.digest,
  );
});

it('shows the custom textarea directly as primary input when options are empty', async () => {
  mountViewer({
    userInput: {
      title: '补充细节',
      context: null,
      questions: [
        {
          id: 'q-free',
          prompt: '请描述你的具体需求',
          selectionMode: 'single',
          required: true,
          allowCustomInput: true,
          customInputPlaceholder: '输入具体背景…',
          options: [],
        },
      ],
      response: null,
    },
  });
  const textarea = await screen.findByLabelText('请描述你的具体需求 补充说明');
  expect(textarea).toBeVisible();
  expect(textarea).toHaveAttribute('rows', '2');
  expect(screen.queryByRole('button', { name: '补充其他说明…' })).not.toBeInTheDocument();
});
