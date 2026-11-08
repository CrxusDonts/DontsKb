import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TaskRow } from '../../../../src/features/personal-agent/agent-center';
import type { PersonalAgentApi } from '../../../../src/features/personal-agent/personal-agent-api';
import type { PersonalTask } from '../../../../src/features/personal-agent/task-stream';

vi.mock('../../../../src/features/personal-agent/use-personal-agent', () => ({ usePersonalAgent: vi.fn() }));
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
    kind: 'edit',
    requestedKind: 'auto',
    status: 'waiting_confirmation',
    modelId: 'model',
    plan: '',
    materials: [],
    proposals: [a, b],
    partialText: '',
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
    />,
  );
  try {
    fireEvent.click(screen.getAllByRole('button', { name: '检查提案与回执' })[0]!);
    await waitFor(() => expect(screen.getByLabelText('修改后')).toHaveTextContent('A完整候选'));
    expect(view.container.querySelectorAll('.personal-proposal-card')).toHaveLength(1);
    expect(screen.getByRole('region', { name: '文章修改提案' })).toHaveFocus();
    expect(screen.getByRole('button', { name: '按原操作重试' })).toBeVisible();
    fireEvent.click(screen.getAllByRole('button', { name: '检查提案与回执' })[0]!);
    await waitFor(() => expect(screen.getByLabelText('修改后')).toHaveTextContent('B完整候选'));
    fireEvent.click(screen.getByRole('button', { name: '确认修改' }));
    await screen.findByText('目标文章尚未安全保存。');
    expect(beforeConfirm).toHaveBeenCalledWith(b.targetId);
    expect(decide).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '关闭提案' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: '检查提案与回执' })[1]).toHaveFocus());
    expect(JSON.parse(localStorage.getItem(keyA)!)).toEqual(unknownA);
    expect(localStorage.getItem(JSON.stringify(['dontskb:agent-approval:v1', 'scope', b.id]))).toBeNull();
  } finally {
    view.unmount();
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: original });
  }
});
