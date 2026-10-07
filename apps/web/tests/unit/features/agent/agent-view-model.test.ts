import { describe, expect, it } from 'vitest';
import type { AgentSnapshot } from '../../../../src/features/agent/agent-types';
import { agentMessageViews, answerStage } from '../../../../src/features/agent/agent-view-model';

const snapshot = {
  messages: [{ id: 'u', role: 'user', runId: 'r', text: '问题', contexts: [], createdAt: '' }],
  runs: [{ id: 'r', status: 'running' }],
  proposals: [],
} as unknown as AgentSnapshot;
describe('agent message projection', () => {
  it('keeps a stable row through generation, repair and authoritative completion', () => {
    const live = agentMessageViews(snapshot, { r: '候选回答' }, { r: 'checking' });
    const repaired = agentMessageViews(snapshot, { r: '补齐后的回答' }, { r: 'repairing' });
    const final = agentMessageViews(
      {
        ...snapshot,
        messages: [...snapshot.messages, { ...snapshot.messages[0]!, id: 'a', role: 'assistant', text: '最终回答' }],
      },
      { r: '旧片段' },
      { r: 'checking' },
    );
    expect(live.at(-1)?.key).toBe(repaired.at(-1)?.key);
    expect(final.at(-1)?.key).toBe(live.at(-1)?.key);
    expect(final.filter(row => row.role === 'assistant')).toHaveLength(1);
    expect(final.at(-1)?.state).toBe('final');
    expect(final.at(-1)?.text).toBe('最终回答');
  });
  it('preserves failed partial text without claiming a completed answer', () => {
    const rows = agentMessageViews(
      { ...snapshot, runs: [{ ...snapshot.runs[0]!, status: 'failed' }] },
      { r: '未完成片段' },
      {},
    );
    expect(rows.at(-1)?.state).toBe('interrupted');
    expect(rows.at(-1)?.text).toBe('未完成片段');
  });
});

it('keeps a completed but blocked continuation visible without claiming generation is still running', () => {
  const rows = agentMessageViews(
    {
      ...snapshot,
      messages: [],
      runs: [{ ...snapshot.runs[0]!, status: 'completed' }],
      tasks: [{ runId: 'r', status: 'blocked' }] as AgentSnapshot['tasks'],
    },
    {},
    {},
  );
  expect(rows).toHaveLength(1);
  expect(answerStage(rows[0]!)).toBe('');
});
