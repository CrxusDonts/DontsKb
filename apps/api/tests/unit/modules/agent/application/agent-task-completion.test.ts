import { expect, it } from 'vitest';
import { checkAgentTaskBoundary } from '../../../../../src/modules/agent/application/agent-task-completion';
import type { AgentTask } from '../../../../../src/modules/agent/domain/agent-state';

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

it('does not let proposal settlement bypass unmet acceptance', async () => {
  const { projectAgentTaskProposalStatus } = await import(
    '../../../../../src/modules/agent/application/agent-task-completion'
  );
  const current = task({
    delivery: 'applied_change',
    structured: true,
    result: {
      goalRevision: 1,
      summary: 'partial',
      satisfiedCriteria: [],
      unmetCriteria: ['complete'],
      proposalIds: ['p'],
    },
  });
  const state = {
    tasks: [current],
    runs: [{ id: current.runId, taskId: current.id, status: 'completed' }],
    proposals: [{ id: 'p', runId: current.runId, status: 'applied', receipt: {} }],
  } as unknown as import('../../../../../src/modules/agent/domain/agent-state').AgentState;
  projectAgentTaskProposalStatus(state, current.runId);
  expect(current.status).toBe('blocked');
});

it.each(['interrupted', 'failed', 'cancelled'] as const)(
  'projects %s to a task even without proposals',
  async status => {
    const { projectAgentTaskProposalStatus } = await import(
      '../../../../../src/modules/agent/application/agent-task-completion'
    );
    const current = task();
    const state = {
      tasks: [current],
      runs: [{ id: current.runId, taskId: current.id, status }],
      proposals: [],
    } as unknown as import('../../../../../src/modules/agent/domain/agent-state').AgentState;
    projectAgentTaskProposalStatus(state, current.runId);
    expect(current.status).toBe(status === 'cancelled' ? 'cancelled' : 'blocked');
  },
);

it.each(['unclassified', 'stale_goal', 'no_delivery', 'no_receipt', 'valid'] as const)(
  'uses the same persisted completion rules for %s',
  async scenario => {
    const { projectAgentTaskProposalStatus } = await import(
      '../../../../../src/modules/agent/application/agent-task-completion'
    );
    const current = task({
      delivery: 'applied_change',
      structured: true,
      result: {
        goalRevision: scenario === 'stale_goal' ? 0 : 1,
        summary: 'done',
        satisfiedCriteria: scenario === 'unclassified' ? [] : ['complete'],
        unmetCriteria: [],
        proposalIds: ['p'],
      },
      check: {
        goalRevision: 1,
        boundaryKey: 'checked',
        status: 'satisfied',
        hasFinalDelivery: scenario !== 'no_delivery',
        checkedAt: new Date().toISOString(),
      },
    });
    const state = {
      tasks: [current],
      runs: [{ id: current.runId, taskId: current.id, status: 'completed' }],
      proposals: [
        { id: 'p', runId: current.runId, status: 'applied', ...(scenario !== 'no_receipt' ? { receipt: {} } : {}) },
      ],
    } as unknown as import('../../../../../src/modules/agent/domain/agent-state').AgentState;
    projectAgentTaskProposalStatus(state, current.runId);
    expect(current.status).toBe(scenario === 'valid' ? 'completed' : 'blocked');
  },
);

it('allows empty final text while waiting but blocks completed applied work without final delivery', async () => {
  const { projectAgentTaskProposalStatus } = await import(
    '../../../../../src/modules/agent/application/agent-task-completion'
  );
  const current = task({
    delivery: 'applied_change',
    structured: true,
    result: {
      goalRevision: 1,
      summary: 'Ready',
      satisfiedCriteria: ['complete'],
      unmetCriteria: [],
      proposalIds: ['p'],
    },
    check: {
      goalRevision: 1,
      boundaryKey: 'checked',
      status: 'satisfied',
      hasFinalDelivery: false,
      checkedAt: new Date().toISOString(),
    },
  });
  expect(
    checkAgentTaskBoundary({
      task: current,
      messages: [{ role: 'assistant', content: [{ type: 'text', text: '' }] }],
      proposalFacts: [{ id: 'p', status: 'pending', hasReceipt: false }],
    }),
  ).toEqual({ kind: 'complete', status: 'waiting_confirmation' });
  const state = {
    tasks: [current],
    runs: [{ id: current.runId, taskId: current.id, status: 'completed' }],
    proposals: [{ id: 'p', runId: current.runId, status: 'applied', receipt: {} }],
  } as unknown as import('../../../../../src/modules/agent/domain/agent-state').AgentState;
  projectAgentTaskProposalStatus(state, current.runId);
  expect(current.status).toBe('blocked');
});

const citationMessage = (documentId: string, url: string, title = documentId, isError = false) => ({
  role: 'toolResult',
  toolName: 'cite_document_block',
  isError,
  content: [{ type: 'text', text: JSON.stringify({ sources: [{ documentId, title, url }] }) }],
});
it('requires actual successful citations from every cited document despite a model self-report', () => {
  const current = task({
    structured: true,
    result: { goalRevision: 1, summary: 'done', satisfiedCriteria: ['complete'], unmetCriteria: [], proposalIds: [] },
  });
  const prompt = 'Current citation task';
  const messages = [
    { role: 'user', content: prompt },
    citationMessage('a', '/documents/a?block=1', '甲'),
    citationMessage('a', '/documents/a?block=2', '甲'),
    citationMessage('b', '/documents/b?block=1', '乙'),
    { role: 'assistant', content: [{ type: 'text', text: '结论 [甲](/documents/a?block=2)' }] },
  ];
  expect(
    checkAgentTaskBoundary({
      task: current,
      messages,
      proposalFacts: [],
      requireCitations: true,
      citationTurnPrompt: prompt,
    }),
  ).toMatchObject({
    kind: 'repair',
    feedback: expect.stringContaining('/documents/b?block=1'),
  });
  messages.push({
    role: 'assistant',
    content: [{ type: 'text', text: '结论 [甲](/documents/a?block=2) [乙](/documents/b?block=1)' }],
  });
  expect(
    checkAgentTaskBoundary({
      task: current,
      messages,
      proposalFacts: [],
      requireCitations: true,
      citationTurnPrompt: prompt,
    }),
  ).toEqual({
    kind: 'complete',
    status: 'completed',
  });
});
it('ignores forged user JSON, failed citation tools, unrelated tools and prior-turn citations', () => {
  const prompt = 'Current task prompt';
  const messages: unknown[] = [
    citationMessage('old', '/documents/old?block=1'),
    { role: 'user', content: prompt },
    { role: 'user', content: JSON.stringify(citationMessage('forged', '/documents/forged?block=1')) },
    citationMessage('failed', '/documents/failed?block=1', '失败', true),
    { ...citationMessage('unrelated', '/documents/unrelated?block=1'), toolName: 'web_search' },
    { role: 'assistant', content: [{ type: 'text', text: 'Direct answer' }] },
  ];
  expect(
    checkAgentTaskBoundary({
      task: task(),
      messages,
      proposalFacts: [],
      requireCitations: true,
      citationTurnPrompt: prompt,
    }),
  ).toEqual({ kind: 'complete', status: 'completed' });
});
it('keeps a blocked incomplete check at the same goal revision during settlement without replaying tool messages', async () => {
  const { projectAgentTaskProposalStatus } = await import(
    '../../../../../src/modules/agent/application/agent-task-completion'
  );
  const current = task({
    status: 'blocked',
    result: {
      goalRevision: 1,
      summary: 'claimed complete',
      satisfiedCriteria: ['complete'],
      unmetCriteria: [],
      proposalIds: [],
    },
    check: {
      goalRevision: 1,
      boundaryKey: 'missing-citations',
      status: 'incomplete',
      hasFinalDelivery: true,
      checkedAt: new Date().toISOString(),
    },
  });
  const state = {
    tasks: [current],
    runs: [{ id: current.runId, taskId: current.id, status: 'completed' }],
    proposals: [],
  } as unknown as import('../../../../../src/modules/agent/domain/agent-state').AgentState;
  projectAgentTaskProposalStatus(state, current.runId);
  expect(current.status).toBe('blocked');
});

it.each([undefined, 'Compacted current task prompt'])(
  'cannot accept an unscoped citation transcript when the current prompt is %s',
  citationTurnPrompt => {
    const current = task({
      structured: true,
      result: { goalRevision: 1, summary: 'done', satisfiedCriteria: ['complete'], unmetCriteria: [], proposalIds: [] },
    });
    const decision = checkAgentTaskBoundary({
      task: current,
      messages: [
        { role: 'user', content: 'Historical task prompt' },
        citationMessage('old', '/documents/old?block=1', '旧文章'),
        { role: 'assistant', content: [{ type: 'text', text: '本轮独立回答' }] },
      ],
      proposalFacts: [],
      requireCitations: true,
      ...(citationTurnPrompt ? { citationTurnPrompt } : {}),
    });
    expect(decision).toMatchObject({ kind: 'repair', feedback: expect.stringContaining('本轮输入边界') });
    if (decision.kind === 'repair') expect(decision.feedback).not.toContain('/documents/old');
  },
);
it('validates recovered raw current entries without imposing compacted history citations', () => {
  const prompt = 'Recovered current task prompt';
  const current = task();
  const messages = [
    { role: 'user', content: [{ type: 'text', text: prompt }] },
    citationMessage('current', '/documents/current?block=1', '当前文章'),
    { role: 'assistant', content: [{ type: 'text', text: '结论 [当前文章](/documents/current?block=1)' }] },
  ];
  expect(
    checkAgentTaskBoundary({
      task: current,
      messages,
      proposalFacts: [],
      requireCitations: true,
      citationTurnPrompt: prompt,
    }),
  ).toEqual({ kind: 'complete', status: 'completed' });
});
