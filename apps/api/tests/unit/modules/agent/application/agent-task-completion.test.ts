import { expect, it } from 'vitest';
import type { AgentTask } from '../../../../../src/modules/agent/domain/agent-state';
import { checkAgentTaskBoundary } from '../../../../../src/modules/agent/application/agent-task-completion';

const task = (overrides: Partial<AgentTask> = {}): AgentTask => ({
  id: crypto.randomUUID(),
  runId: crypto.randomUUID(),
  requestMessageId: crypto.randomUUID(),
  goal: 'Answer',
  goalRevision: 1,
  delivery: 'answer',
  structured: false,
  criteria: ['complete'],
  progress: [],
  status: 'active',
  modelRequests: 0,
  toolCalls: 0,
  repairCount: 0,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  ...overrides,
});
const answer = [
  { role: 'user', content: [{ type: 'text', text: 'Question' }] },
  { role: 'assistant', content: [{ type: 'text', text: 'Answer' }] },
];

it('allows a simple answer without forcing a task tool round trip', () => {
  expect(checkAgentTaskBoundary({ task: task(), messages: answer, proposalFacts: [] })).toEqual({
    kind: 'complete',
    status: 'completed',
  });
});

it('requires a structured task to classify every criterion at the current goal revision', () => {
  const structured = task({
    progress: [{ id: 'read', label: 'Read', status: 'completed' }],
    result: { goalRevision: 1, summary: 'Draft', satisfiedCriteria: [], unmetCriteria: ['complete'], proposalIds: [] },
  });
  expect(checkAgentTaskBoundary({ task: structured, messages: answer, proposalFacts: [] })).toMatchObject({
    kind: 'repair',
    feedback: expect.stringContaining('complete'),
  });
});

it('does not let an old result complete a revised goal', () => {
  const revised = task({
    goalRevision: 2,
    progress: [{ id: 'read', label: 'Read', status: 'completed' }],
    result: { goalRevision: 1, summary: 'Old', satisfiedCriteria: ['complete'], unmetCriteria: [], proposalIds: [] },
  });
  expect(checkAgentTaskBoundary({ task: revised, messages: answer, proposalFacts: [] })).toMatchObject({
    kind: 'repair',
  });
});

it('maps a pending proposal to waiting confirmation', () => {
  expect(
    checkAgentTaskBoundary({
      task: task({
        delivery: 'proposal',
        structured: true,
        result: {
          goalRevision: 1,
          summary: 'Ready',
          satisfiedCriteria: ['complete'],
          unmetCriteria: [],
          proposalIds: ['proposal'],
        },
      }),
      messages: [],
      proposalFacts: [{ id: 'proposal', status: 'pending', hasReceipt: false }],
    }),
  ).toEqual({ kind: 'complete', status: 'waiting_confirmation' });
});

it('does not accept a model claim as an applied change receipt', () => {
  const applied = task({
    delivery: 'applied_change',
    structured: true,
    result: {
      goalRevision: 1,
      summary: 'Saved',
      satisfiedCriteria: ['complete'],
      unmetCriteria: [],
      proposalIds: ['proposal'],
    },
  });
  expect(
    checkAgentTaskBoundary({
      task: applied,
      messages: answer,
      proposalFacts: [{ id: 'proposal', status: 'applied', hasReceipt: false }],
    }),
  ).toMatchObject({ kind: 'repair', feedback: expect.stringContaining('回执') });
});

it('requires a proposal delivery to name a real task proposal', () => {
  const proposal = task({
    delivery: 'proposal',
    structured: true,
    result: { goalRevision: 1, summary: 'Ready', satisfiedCriteria: ['complete'], unmetCriteria: [], proposalIds: [] },
  });
  expect(checkAgentTaskBoundary({ task: proposal, messages: answer, proposalFacts: [] })).toMatchObject({
    kind: 'repair',
  });
  expect(
    checkAgentTaskBoundary({
      ...{ task: { ...proposal, result: { ...proposal.result!, proposalIds: ['missing'] } }, messages: answer },
      proposalFacts: [],
    }),
  ).toMatchObject({ kind: 'repair', feedback: expect.stringContaining('不属于当前任务') });
});
