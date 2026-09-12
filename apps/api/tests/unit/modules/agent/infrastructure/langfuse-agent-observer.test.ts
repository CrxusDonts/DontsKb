import type {
  AgentObservationStart,
  AgentRunOutcome,
} from '../../../../../src/modules/agent/application/agent-observer.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const captured = vi.hoisted(() => ({
  spans: [] as Array<{
    name: string;
    attributes: Record<string, unknown>;
    spanContext(): { traceId: string; spanId: string };
    parentSpanContext?: { spanId: string };
  }>,
  fail: false,
  hang: false,
}));
vi.mock('@langfuse/otel', () => ({
  LangfuseSpanProcessor: class {
    onStart() {
      if (captured.fail) throw new Error('secret upstream body');
    }
    onEnd(span: (typeof captured.spans)[number]) {
      captured.spans.push(span);
    }
    forceFlush() {
      return Promise.resolve();
    }
    shutdown() {
      if (captured.hang) return new Promise(() => {});
      return captured.fail ? Promise.reject(new Error('secret')) : Promise.resolve();
    }
  },
}));
import { createLangfuseAgentObserver } from '../../../../../src/modules/agent/infrastructure/langfuse-agent-observer.js';

const config = { enabled: true, publicKey: 'public-test', secretKey: 'secret-test', region: 'eu' as const };
const root = {
  kind: 'run' as const,
  name: 'agent.run',
  sessionId: 'session-1',
  runId: 'run-1',
  traceId: 'a'.repeat(32),
};

describe('Langfuse agent observer', () => {
  beforeEach(() => {
    captured.spans = [];
    captured.fail = false;
    captured.hang = false;
  });
  it('maps hierarchy and final usage once without accepting payload', async () => {
    const observer = createLangfuseAgentObserver(config);
    const run = observer.begin(root);
    const generation = observer.begin({
      ...root,
      kind: 'model',
      name: 'model.request',
      parentSpanId: run.spanId,
      model: 'test-model',
      input: 'private document',
    } as AgentObservationStart);
    generation.end({ status: 'success', usage: { inputTokens: 12, outputTokens: 3 } });
    generation.end({ status: 'success', usage: { inputTokens: 12, outputTokens: 3 } });
    run.end({ status: 'success' });
    expect(captured.spans).toHaveLength(2);
    expect(captured.spans[0]?.spanContext().traceId).toBe(root.traceId);
    expect(captured.spans[0]?.parentSpanContext?.spanId).toBe(run.spanId);
    expect(captured.spans[0]?.attributes['langfuse.observation.type']).toBe('generation');
    expect(captured.spans[0]?.attributes['session.id']).toBe('session-1');
    expect(JSON.stringify(captured.spans.map(span => span.attributes))).not.toContain('private document');
    expect(captured.spans[0]?.attributes['langfuse.observation.usage_details']).toBe(
      JSON.stringify({ input: 12, output: 3 }),
    );
    await observer.shutdown();
  });
  it('disabled or failed tracing never throws into business operations', async () => {
    const disabled = createLangfuseAgentObserver({ enabled: false });
    expect(() => disabled.begin(root).end({ status: 'cancelled' })).not.toThrow();
    expect(captured.spans).toHaveLength(0);
    await expect(disabled.shutdown()).resolves.toBeUndefined();
    captured.fail = true;
    const failed = createLangfuseAgentObserver(config);
    expect(() => failed.begin(root).end({ status: 'failed', errorCode: 'model_failed' })).not.toThrow();
    await expect(failed.shutdown()).resolves.toBeUndefined();
  });
  it('bounds shutdown even when the exporter never settles', async () => {
    vi.useFakeTimers();
    try {
      captured.hang = true;
      const observer = createLangfuseAgentObserver(config);
      const shutdown = observer.shutdown();
      await vi.advanceTimersByTimeAsync(2500);
      await expect(shutdown).resolves.toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
  it('does not inherit another concurrent run trace', async () => {
    const observer = createLangfuseAgentObserver(config);
    const first = observer.begin(root);
    const second = observer.begin({ ...root, sessionId: 'session-2', traceId: 'b'.repeat(32) });
    second.end({ status: 'cancelled' });
    first.end({ status: 'success' });
    expect(captured.spans.map(span => span.spanContext().traceId)).toEqual(['b'.repeat(32), 'a'.repeat(32)]);
    await observer.shutdown();
  });
});

it('exports cached usage, first-token time and a safe failure classification', async () => {
  captured.spans = [];
  const observer = createLangfuseAgentObserver(config);
  const span = observer.begin({ ...root, kind: 'model', name: 'model_request', policyVersion: 'policy-v2' });
  span.end({
    status: 'success',
    firstTokenAt: 1788910000000,
    usage: { inputTokens: 36442, cacheReadTokens: 36352, cacheWriteTokens: 0, outputTokens: 54, totalTokens: 36496 },
  });
  const attrs = captured.spans[0]!.attributes;
  expect(JSON.parse(String(attrs['langfuse.observation.usage_details']))).toEqual({
    input: 90,
    input_cached: 36352,
    input_cache_creation: 0,
    output: 54,
    total: 36496,
  });
  expect(attrs['langfuse.observation.completion_start_time']).toBeDefined();
  const tool = observer.begin({ ...root, kind: 'tool', name: 'read_document' });
  tool.end({ status: 'failed', errorCode: 'result_too_large' });
  expect(captured.spans[1]!.attributes['langfuse.observation.status_message']).toBe('result_too_large');
  await observer.shutdown();
});

it('propagates trace identity, captures bounded content only when enabled and treats approval wait as normal', async () => {
  captured.spans = [];
  const observer = createLangfuseAgentObserver({ ...config, captureContent: true });
  const run = observer.begin({
    ...root,
    traceName: 'agent_run',
    input: { question: 'Read me', apiKey: 'never-export' },
  });
  const turn = observer.begin({ ...root, kind: 'turn', name: 'agent_turn', parentSpanId: run.spanId, turnIndex: 1 });
  turn.end({ status: 'success' });
  run.end({ status: 'waiting', output: { answer: 'Prepared' } });
  expect(captured.spans.every(s => s.attributes['langfuse.trace.name'] === 'agent_run')).toBe(true);
  const attrs = captured.spans[1]!.attributes;
  expect(attrs['langfuse.observation.type']).toBe('agent');
  expect(attrs['langfuse.observation.level']).toBe('DEFAULT');
  expect(JSON.stringify(attrs)).toContain('Read me');
  expect(JSON.stringify(attrs)).toContain('Prepared');
  expect(JSON.stringify(attrs)).not.toContain('never-export');
  await observer.shutdown();
});

it('keeps failure facts as span attributes even when content capture is disabled', async () => {
  captured.spans = [];
  const observer = createLangfuseAgentObserver(config);
  const tool = observer.begin({ ...root, kind: 'tool', name: 'prepare_change' });
  tool.end({
    status: 'failed',
    errorCode: 'content_invalid',
    errorFacts: {
      issueCount: 49,
      issueCodes: ['missing_block_id', 'invalid_structure'],
      expected: 17,
      provided: 16,
      repeatedFailures: 2,
    },
  });
  const attrs = captured.spans[0]!.attributes;
  expect(attrs['langfuse.observation.status_message']).toBe('content_invalid');
  expect(attrs['dontskb.error.issue_count']).toBe(49);
  expect(attrs['dontskb.error.issue_codes']).toBe('missing_block_id,invalid_structure');
  expect(attrs['dontskb.error.expected']).toBe(17);
  expect(attrs['dontskb.error.provided']).toBe(16);
  expect(attrs['dontskb.error.repeated_failures']).toBe(2);
  expect(JSON.stringify(attrs)).not.toContain('langfuse.observation.input');
  await observer.shutdown();
});

it('records the derived run outcome and drops values outside its vocabulary', async () => {
  captured.spans = [];
  const observer = createLangfuseAgentObserver(config);
  const answered = observer.begin({ ...root, name: 'agent_run' });
  answered.end({ status: 'success', outcome: 'answered_with_failed_steps' });
  expect(captured.spans[0]!.attributes['dontskb.run.outcome']).toBe('answered_with_failed_steps');
  const injected = observer.begin({ ...root, name: 'agent_run' });
  injected.end({ status: 'success', outcome: 'private database error' as AgentRunOutcome });
  expect(captured.spans[1]!.attributes['dontskb.run.outcome']).toBeUndefined();
  await observer.shutdown();
});
