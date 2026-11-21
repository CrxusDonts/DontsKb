import { expect, it } from 'vitest';
import { conversationAttention } from '../../../../src/features/personal-agent/conversation/conversation-attention';
import { agentSearch } from '../../../../src/features/personal-agent/conversation/conversation-location';
import type { PersonalTask } from '../../../../src/features/personal-agent/runtime/task-stream';

const now = Date.parse('2026-11-14T00:00:00Z');
const task = (status: string, extra = {}) =>
  ({
    id: status,
    goal: '目标',
    goalRevision: 2,
    createdAt: '2026-11-14T00:00:00Z',
    status,
    proposals: [],
    ...extra,
  }) as unknown as PersonalTask;
it('provides targets for active work, without giving conversations a completed state', () => {
  const result = conversationAttention(
    ['completed', 'blocked', 'failed', 'cancelled', 'queued', 'stopping', 'running'].map(s => task(s)),
    now,
  );
  expect(result.map(a => a.taskId)).toEqual(['running', 'stopping', 'queued']);
  expect(result.every(a => a.kind === 'task' && a.proposalId === null)).toBe(true);
});
it('only asks for current unexpired pending proposals, never executing or unknown work', () => {
  const proposals = ['pending', 'executing', 'unknown', 'applied', 'rejected'].map(status => ({
    id: status,
    status,
    goalRevision: 2,
    summary: status,
    expiresAt: '2026-11-15T00:00:00Z',
  }));
  proposals.push(
    { ...proposals[0]!, id: 'expired', expiresAt: '2026-11-13T00:00:00Z' },
    { ...proposals[0]!, id: 'old-goal', goalRevision: 1 },
  );
  const waiting = task('waiting_confirmation', { proposals });
  expect(conversationAttention([waiting], now)).toEqual([
    { kind: 'approval', taskId: waiting.id, proposalId: 'pending', title: 'pending', status: 'pending' },
  ]);
  expect(conversationAttention([{ ...waiting, status: 'completed' }], now)).toEqual([]);
});
it('retains only bounded consistent location parameters', () => {
  expect(agentSearch({ c: ' c ', task: 't', proposal: 'p' })).toEqual({ c: 'c', task: 't', proposal: 'p' });
  expect(agentSearch({ task: 't', proposal: 'p' })).toEqual({});
  expect(agentSearch({ c: 'c', proposal: 'p' })).toEqual({ c: 'c' });
  expect(agentSearch({ c: 'c', task: 'x'.repeat(129) })).toEqual({ c: 'c' });
  expect(agentSearch({ captureId: ' cap-1 ', docId: 'doc-2' })).toEqual({ captureId: 'cap-1', docId: 'doc-2' });
  expect(agentSearch({ c: 'c', captureId: 'cap-1' })).toEqual({ c: 'c' });
});
