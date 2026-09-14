import { randomBytes, randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import type { AgentEngine, KnowledgeTool } from '../../src/modules/agent/application/agent-engine';
import { noopAgentObserver } from '../../src/modules/agent/application/agent-observer';
import { PiAgentEngine } from '../../src/modules/agent/infrastructure/pi-agent-engine';
import cases from './agent-task-cases.json';

const baseUrl = process.env.AGENT_EVAL_BASE_URL;
const apiKey = process.env.AGENT_EVAL_API_KEY;
const modelId = process.env.AGENT_EVAL_MODEL_ID;
const configured = Boolean(baseUrl && apiKey && modelId);
const repetitions = Number(process.env.AGENT_EVAL_REPETITIONS ?? 3);

it.skipIf(!configured)('runs the twelve synthetic prompts as a bounded real-provider AgentHarness smoke', async () => {
  expect(repetitions).toBeGreaterThan(0);
  const records: Record<string, unknown>[] = [];
  for (const scenario of cases) {
    for (let attempt = 1; attempt <= repetitions; attempt++) {
      let submitted = false;
      let answer = '';
      let modelRequests = 0;
      let toolCalls = 0;
      const usageBySpan = new Map<string, Record<string, number>>();
      const tools: KnowledgeTool[] = [
        {
          name: 'read_synthetic_material',
          description: 'Read the synthetic evaluation material.',
          properties: {},
          required: [],
          replay: 'safe',
          execute: async () => ({ materials: scenario.materials }),
        },
        {
          name: 'submit_synthetic_result',
          description: 'Submit the completed synthetic evaluation result.',
          properties: { summary: { type: 'string' } },
          required: ['summary'],
          replay: 'never',
          execute: async input => {
            submitted = typeof input.summary === 'string' && input.summary.length > 0;
            return { submitted };
          },
        },
      ];
      const started = performance.now();
      const engine = new PiAgentEngine();
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort('timeout'), 300_000);
      timeout.unref();
      const input: Parameters<AgentEngine['execute']>[0] = {
        model: {
          id: modelId!,
          name: modelId!,
          baseUrl: baseUrl!,
          supportsImages: false,
          supportsReasoning: false,
          contextWindow: 32_000,
          maxOutputTokens: 1_500,
        },
        getApiKey: async () => apiKey!,
        check: async () => {
          if (controller.signal.aborted) throw new Error('timeout');
        },
        reserveBudget: async kind => {
          if (kind === 'model' && ++modelRequests > 12) throw new Error('model budget exceeded');
          if (kind === 'tool' && ++toolCalls > 32) throw new Error('tool budget exceeded');
        },
        taskContext: async () => ({
          goal: scenario.prompt,
          delivery: scenario.delivery,
          criteria: ['必须读取合成材料', '必须提交合成结果', '最终回答直接回应请求'],
          materials: scenario.materials,
        }),
        prompt: `${scenario.prompt}\n\nYou must call read_synthetic_material, then submit_synthetic_result, then answer.`,
        tools,
        observer: noopAgentObserver,
        conversationId: randomUUID(),
        runId: randomUUID(),
        leaseOwner: 'eval',
        fencingToken: 1,
        traceId: randomBytes(16).toString('hex'),
        parentSpanId: randomBytes(8).toString('hex'),
        signal: controller.signal,
        emit: async (type, payload) => {
          if (type === 'assistant_message') answer = String(payload.text ?? '');
          if (type === 'model_status' && payload.usage && typeof payload.spanId === 'string')
            usageBySpan.set(payload.spanId, payload.usage as Record<string, number>);
        },
        checkResult: async () => (submitted && answer.trim() ? undefined : '先读取材料、提交结果并给出最终回答。'),
      };
      let outcome = 'completed';
      try {
        await engine.execute(input);
      } catch {
        outcome = 'failed';
      } finally {
        clearTimeout(timeout);
      }
      const usage = [...usageBySpan.values()].reduce<{
        inputTokens: number;
        outputTokens: number;
        totalTokens: number;
      }>(
        (sum, item) => ({
          inputTokens: sum.inputTokens + (item.inputTokens ?? 0),
          outputTokens: sum.outputTokens + (item.outputTokens ?? 0),
          totalTokens: sum.totalTokens + (item.totalTokens ?? 0),
        }),
        { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      );
      records.push({
        scenario: scenario.id,
        attempt,
        outcome,
        submitted,
        answerCharacters: answer.length,
        modelRequests,
        toolCalls,
        durationMs: Math.round(performance.now() - started),
        usage,
      });
    }
  }
  process.stdout.write(`${JSON.stringify({ kind: 'agent-task-provider-harness-smoke', records })}\n`);
  expect(records.every(record => record.outcome === 'completed' && record.submitted === true)).toBe(true);
});
