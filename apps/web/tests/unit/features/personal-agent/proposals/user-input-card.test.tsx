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

it('validates required questions, supports single/multiple choice + custom input, and shows resolved summary', async () => {
  const user = userEvent.setup();
  const { api, refresh } = mountViewer();

  await screen.findByText('你希望产出什么形式？');
  expect(screen.getByText('推荐')).toBeInTheDocument();

  // Submitting before answering the required question shows validation alert
  await user.click(screen.getByRole('button', { name: '提交回复并继续' }));
  expect(screen.getByRole('alert')).toHaveTextContent('第 1 题');
  expect(api.respond).not.toHaveBeenCalled();

  // Single-select choice + multi-select choices + custom input
  await user.click(screen.getByRole('radio', { name: /完整文档/ }));
  await user.click(screen.getByRole('checkbox', { name: /系统架构/ }));
  await user.click(screen.getByRole('checkbox', { name: /性能优化/ }));
  fireEvent.change(screen.getByLabelText('你希望产出什么形式？ 补充说明'), {
    target: { value: '加上部署拓扑' },
  });

  await user.click(screen.getByRole('button', { name: '提交回复并继续' }));

  await waitFor(() => expect(api.respond).toHaveBeenCalledTimes(1));
  expect(api.respond).toHaveBeenCalledWith(
    'p-ask-1',
    expect.stringMatching(/^[0-9a-f-]{36}$/i),
    baseProposal.digest,
    false,
    [
      { questionId: 'q1', selectedOptionIds: ['doc'], customText: '加上部署拓扑' },
      { questionId: 'q2', selectedOptionIds: ['arch', 'perf'], customText: null },
    ],
  );
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(screen.getByText('已回复')).toBeInTheDocument();
  expect(screen.getByText(/完整文档/)).toBeInTheDocument();
  expect(screen.getByText(/加上部署拓扑/)).toBeInTheDocument();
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
