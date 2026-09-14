import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { checkAgentTaskBoundary } from '../../src/modules/agent/application/agent-task-completion';
import type { AgentTask } from '../../src/modules/agent/domain/agent-state';

type Case = {
  id: string;
  category: string;
  prompt: string;
  materials: string[];
  delivery: AgentTask['delivery'];
  requiresStructuredResult: boolean;
};
const cases = JSON.parse(readFileSync(new URL('./agent-task-cases.json', import.meta.url), 'utf8')) as Case[];

it('keeps the published twelve-scenario synthetic contract set executable', () => {
  expect(cases).toHaveLength(12);
  expect(new Set(cases.map(item => item.id)).size).toBe(12);
  for (const scenario of cases) {
    expect(scenario.prompt.length).toBeGreaterThan(0);
    expect(scenario.materials.length).toBeGreaterThan(0);
    const task: AgentTask = {
      id: crypto.randomUUID(),
      runId: crypto.randomUUID(),
      requestMessageId: crypto.randomUUID(),
      goal: scenario.prompt,
      goalRevision: 1,
      delivery: scenario.delivery,
      structured: scenario.requiresStructuredResult,
      criteria: ['完成场景要求'],
      progress: scenario.requiresStructuredResult
        ? [{ id: 'work', label: scenario.category, status: 'in_progress' }]
        : [],
      status: 'active',
      modelRequests: 0,
      toolCalls: 0,
      repairCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const decision = checkAgentTaskBoundary({
      task,
      messages: [{ role: 'assistant', content: [{ type: 'text', text: '先结束' }] }],
      proposalFacts: [],
    });
    expect(decision.kind, scenario.id).toBe(
      scenario.requiresStructuredResult || scenario.delivery === 'proposal' ? 'repair' : 'complete',
    );
  }
});
