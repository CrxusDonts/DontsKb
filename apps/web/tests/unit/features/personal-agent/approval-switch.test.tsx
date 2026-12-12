import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TaskRow } from '../../../../src/features/personal-agent/messages/task-row';
import type { PersonalAgentApi } from '../../../../src/features/personal-agent/personal-agent-api';
import type { PersonalTask } from '../../../../src/features/personal-agent/runtime/task-stream';

vi.mock('../../../../src/features/personal-agent/runtime/use-personal-agent', () => ({ usePersonalAgent: vi.fn() }));
vi.mock('../../../../src/features/auth/account-scope', () => ({ useAccountId: () => 'owner' }));
vi.mock('../../../../src/platform/runtime', () => ({
  getPlatform: () => ({ apiOrigin: 'http://local', storage: globalThis.localStorage }),
}));

it('never transfers an unknown decision to a different inline proposal or bypasses its editor guard', async () => {
  localStorage.clear();
  const original = window.matchMedia;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  });
  const a = {
    id: 'proposal-a',
    taskId: 'task',
    kind: 'document_edit' as const,
    targetId: 'document-a',
    baseRevision: 1,
    goalRevision: 1,
    summary: '提案A',
    digest: 'a'.repeat(64),
    status: 'pending' as const,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  };
  const b = { ...a, id: 'proposal-b', targetId: 'document-b', summary: '提案B', digest: 'b'.repeat(64) };
  const keyA = JSON.stringify(['dontskb:agent-approval:v1', 'scope', a.id]);
  const unknownA = { action: 'confirm', operationId: crypto.randomUUID(), digest: a.digest };
  localStorage.setItem(keyA, JSON.stringify(unknownA));
  const decide = vi.fn(),
    beforeConfirm = vi.fn().mockResolvedValue(false);
  const api = {
    proposal: vi.fn(async (id: string) => ({
      proposal: id === a.id ? a : b,
      beforeTitle: '原文',
      afterTitle: '候选',
      beforeMarkdown: '原文',
      afterMarkdown: id === a.id ? 'A完整候选' : 'B完整候选',
      beforeContent: null,
      afterContent: null,
      warnings: [],
      changedBlockIds: [],
    })),
    decide,
  } as unknown as PersonalAgentApi;
  const task: PersonalTask = {
    id: 'task',
    conversationId: 'conversation',
    goal: '修改两篇文章',
    goalRevision: 1,
    status: 'waiting_confirmation',
    modelId: 'model',
    plan: '',
    materials: [],
    proposals: [a, b],
    deliveries: [],

    modelRequests: 1,
    activeMillis: 1,
    toolCalls: 1,
    authorization: 1,
    historyTurns: 0,
    historyOmitted: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <TaskRow
        task={task}
        busy={false}
        cancel={vi.fn()}
        action={vi.fn()}
        pendingEdit={() => null}
        material={vi.fn()}
        proposalApi={api}
        approvalScope="scope"
        refreshAfterWrite={vi.fn()}
        beforeConfirm={beforeConfirm}
      />
    </QueryClientProvider>,
  );
  try {
    const regions = await screen.findAllByRole('region', { name: '文章修改提案' });
    fireEvent.click(within(regions[0]!).getByRole('button', { name: '查看原提案' }));
    expect(await screen.findByText('A完整候选')).toBeVisible();
    expect(screen.getByRole('button', { name: '核实结果' })).toBeVisible();
    expect(
      within(screen.getByRole('region', { name: '审阅文章' })).queryByRole('button', { name: '确认保存' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '返回对话' }));
    const review = within(regions[1]!).getByRole('button', { name: '查看差异' });
    review.focus();
    fireEvent.click(review);
    expect(await screen.findByText('B完整候选')).toBeVisible();
    fireEvent.mouseDown(screen.getByRole('tab', { name: '查看差异' }), { button: 0 });
    expect(screen.getByLabelText('审阅内容')).toHaveTextContent('B完整候选');
    fireEvent.click(within(screen.getByRole('region', { name: '审阅文章' })).getByRole('button', { name: '确认保存' }));
    await screen.findByText('目标文章尚未安全保存。');
    expect(beforeConfirm).toHaveBeenCalledWith(b.targetId);
    expect(decide).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '返回对话' }));
    await waitFor(() => expect(review).toHaveFocus());
    expect(JSON.parse(localStorage.getItem(keyA)!)).toEqual(unknownA);
    expect(localStorage.getItem(JSON.stringify(['dontskb:agent-approval:v1', 'scope', b.id]))).toBeNull();
  } finally {
    view.unmount();
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: original });
  }
});
