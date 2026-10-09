import { expect, it } from 'vitest';
import { agentPolicyVersion } from '../../src/modules/agent/application/agent-policy';
import { businessCases } from '../support/agent-business-cases';
import { type EvalBudget, executeBusinessModel } from '../support/agent-business-harness';

const baseUrl = process.env.AGENT_EVAL_BASE_URL;
const apiKey = process.env.AGENT_EVAL_API_KEY;
const modelId = process.env.AGENT_EVAL_MODEL_ID;
const configured = Boolean(baseUrl && apiKey && modelId);
const repetitions = Number(process.env.AGENT_EVAL_REPETITIONS ?? 1);
const requestedCases = (process.env.AGENT_EVAL_CASES ?? '').split(',').filter(Boolean);
const selectedCases = businessCases.filter(scenario => !requestedCases.length || requestedCases.includes(scenario.id));
const budget: EvalBudget = {
  startedAt: 0,
  modelRequests: 0,
  maxModelRequests: Number(process.env.AGENT_EVAL_MAX_MODEL_REQUESTS ?? 64),
  maxDurationMs: Number(process.env.AGENT_EVAL_MAX_DURATION_SECONDS ?? 1800) * 1000,
};

it('validates real-provider evaluation configuration without emitting credentials', () => {
  expect(Number.isInteger(repetitions) && repetitions >= 1 && repetitions <= 3).toBe(true);
  expect(
    selectedCases.length > 0 && requestedCases.every(id => businessCases.some(scenario => scenario.id === id)),
  ).toBe(true);
  expect(
    Number.isInteger(budget.maxModelRequests) && budget.maxModelRequests >= 1 && budget.maxModelRequests <= 256,
  ).toBe(true);
  expect(
    Number.isInteger(budget.maxDurationMs) && budget.maxDurationMs >= 1000 && budget.maxDurationMs <= 3_600_000,
  ).toBe(true);
  if (configured) {
    const url = new URL(baseUrl!);
    expect(
      url.protocol === 'https:' &&
        url.hostname === 'api.deepseek.com' &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash,
    ).toBe(true);
    expect(/^[a-zA-Z0-9._-]{1,100}$/.test(modelId!)).toBe(true);
  }
});

for (const scenario of selectedCases) {
  for (let attempt = 1; attempt <= repetitions; attempt++) {
    it.skipIf(!configured)(
      `real business tools: ${scenario.id}, attempt ${attempt}`,
      async () => {
        const harness = await scenario.create();
        const record = await executeBusinessModel(
          harness,
          {
            id: modelId!,
            name: modelId!,
            baseUrl: baseUrl!,
            supportsImages: false,
            supportsReasoning: false,
            contextWindow: 128_000,
            maxOutputTokens: 3_000,
          },
          apiKey!,
          budget,
        );
        const assertions = scenario.check(harness);
        process.stdout.write(
          `${JSON.stringify({
            kind: 'agent-business-model-eval',
            scenario: scenario.id,
            attempt,
            modelId,
            policyVersion: agentPolicyVersion,
            recoveryInjection: scenario.id === 'argument-repair' ? 'deterministic' : undefined,
            ...record,
            assertions,
            totalModelRequests: budget.modelRequests,
          })}\n`,
        );
        expect(record.outcome, `${scenario.id}: provider outcome`).toBe('completed');
        for (const [criterion, satisfied] of Object.entries(assertions))
          expect(satisfied, `${scenario.id}: ${criterion}`).toBe(true);
      },
      320_000,
    );
  }
}
