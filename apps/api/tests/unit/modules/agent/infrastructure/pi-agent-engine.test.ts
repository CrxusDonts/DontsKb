import { randomBytes } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';
import { createAssistantMessageEventStream, type AssistantMessage } from '@earendil-works/pi-ai';
import type { AgentEngine } from '../../../../../src/modules/agent/application/agent-engine';
import type {
  AgentObservationEnd,
  AgentObservationStart,
} from '../../../../../src/modules/agent/application/agent-observer';
const provider = vi.hoisted(() => ({ stream: vi.fn() }));
vi.mock('@earendil-works/pi-ai/api/openai-responses', () => ({ streamSimple: provider.stream }));
import { AgentToolFailure } from '../../../../../src/modules/agent/application/agent-tool-failure';
import { PiAgentEngine } from '../../../../../src/modules/agent/infrastructure/pi-agent-engine';
function response(content: AssistantMessage['content'], reason: AssistantMessage['stopReason'] = 'stop') {
  const message: AssistantMessage = {
    role: 'assistant',
    content,
    api: 'openai-responses',
    provider: 'openai',
    model: 'test',
    timestamp: Date.now(),
    stopReason: reason,
    usage: {
      input: 10,
      output: 2,
      cacheRead: 5,
      cacheWrite: 0,
      totalTokens: 17,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
  };
  const stream = createAssistantMessageEventStream();
  stream.push({ type: 'done', reason: reason as 'stop', message });
  stream.end(message);
  return stream;
}
function fixture() {
  const spans: Array<{ start: AgentObservationStart; end?: AgentObservationEnd | undefined }> = [];
  const emit = vi.fn(async (_type: string, _payload: Record<string, unknown>) => {});
  const execute = vi.fn(async () => ({ text: 'Result' }));
  const input: Parameters<AgentEngine['execute']>[0] = {
    model: {
      id: 'test',
      name: 'Test',
      baseUrl: 'https://example.test',
      supportsImages: false,
      supportsReasoning: false,
      contextWindow: 32000,
      maxOutputTokens: 1000,
    },
    getApiKey: async () => 'fake-test',
    check: async () => {},
    prompt: 'Read',
    history: [],
    tools: [{ name: 'read', description: 'Read', properties: { id: { type: 'string' } }, required: ['id'], execute }],
    conversationId: 'conversation',
    runId: 'run',
    traceId: 'a'.repeat(32),
    parentSpanId: 'b'.repeat(16),
    signal: new AbortController().signal,
    emit,
    checkpoint: vi.fn(async () => {}),
    observer: {
      begin(start) {
        const entry = { start, end: undefined as AgentObservationEnd | undefined };
        spans.push(entry);
        return {
          traceId: start.traceId,
          spanId: start.spanId ?? randomBytes(8).toString('hex'),
          end(result) {
            entry.end ??= result;
          },
        };
      },
      shutdown: async () => {},
    },
  };
  return { input, spans, emit, execute };
}
beforeEach(() => provider.stream.mockReset());
it('groups real Pi turns and tool IDs, including input/output and cached usage', async () => {
  const f = fixture();
  provider.stream
    .mockImplementationOnce(() =>
      response([{ type: 'toolCall', id: 'call-1', name: 'read', arguments: { id: 'doc' } }], 'toolUse'),
    )
    .mockImplementationOnce(() => response([{ type: 'text', text: 'Answer' }]));
  await new PiAgentEngine().execute(f.input);
  const turns = f.spans.filter(s => s.start.kind === 'turn');
  const models = f.spans.filter(s => s.start.kind === 'model');
  const tool = f.spans.find(s => s.start.kind === 'tool')!;
  expect(turns).toHaveLength(2);
  expect(models).toHaveLength(2);
  expect(tool.start).toMatchObject({ turnIndex: 1, toolCallId: 'call-1', parentSpanId: turns[0]!.start.spanId });
  expect(models[0]!.start.parentSpanId).toBe(tool.start.parentSpanId);
  expect(tool.end).toMatchObject({ status: 'success', output: { text: 'Result' } });
  expect(models[0]!.end?.usage).toMatchObject({ inputTokens: 15, cacheReadTokens: 5, totalTokens: 17 });
  expect(f.spans.every(s => s.end)).toBe(true);
  expect(f.emit).toHaveBeenCalledWith(
    'model_status',
    expect.objectContaining({ resultSummary: expect.objectContaining({ excerpt: 'Answer', toolCallCount: 0 }) }),
  );
  expect(f.emit.mock.calls.filter(([type]) => type === 'tool_status')).toHaveLength(2);
  expect(f.emit).toHaveBeenCalledWith(
    'tool_status',
    expect.objectContaining({ status: 'completed', resultSummary: { excerpt: 'Result', truncated: false } }),
  );
  expect(f.emit).toHaveBeenCalledWith(
    'model_status',
    expect.objectContaining({
      status: 'running',
      inputSummary: expect.objectContaining({ toolCount: 1, maxOutputTokens: 1000 }),
    }),
  );
});
it('records tool validation failure without invoking its handler', async () => {
  const f = fixture();
  provider.stream
    .mockImplementationOnce(() => response([{ type: 'toolCall', id: 'bad', name: 'read', arguments: {} }], 'toolUse'))
    .mockImplementationOnce(() => response([{ type: 'text', text: 'Cannot read' }]));
  await new PiAgentEngine().execute(f.input);
  expect(f.execute).not.toHaveBeenCalled();
  expect(f.spans.find(s => s.start.kind === 'tool')?.end).toMatchObject({
    status: 'failed',
    errorCode: 'invalid_arguments',
  });
});
it('does not reclassify a successful tool when storing its event fails', async () => {
  const f = fixture();
  provider.stream.mockImplementationOnce(() =>
    response([{ type: 'toolCall', id: 'call-1', name: 'read', arguments: { id: 'doc' } }], 'toolUse'),
  );
  f.emit.mockImplementation(async (type, payload) => {
    if (type === 'tool_status' && payload.status === 'completed') throw new Error('private database error');
  });
  await expect(new PiAgentEngine().execute(f.input)).rejects.toThrow('persistence_failed');
  expect(f.execute).toHaveBeenCalledTimes(1);
  expect(f.spans.find(s => s.start.kind === 'tool')?.end?.status).toBe('success');
  expect(f.spans.find(s => s.start.kind === 'turn')?.end).toMatchObject({
    status: 'failed',
    errorCode: 'persistence_failed',
  });
});
it('closes a tool observation if its starting event cannot be persisted', async () => {
  const f = fixture();
  provider.stream.mockImplementationOnce(() =>
    response([{ type: 'toolCall', id: 'call-1', name: 'read', arguments: { id: 'doc' } }], 'toolUse'),
  );
  f.emit.mockImplementation(async type => {
    if (type === 'tool_status') throw new Error('database');
  });
  await expect(new PiAgentEngine().execute(f.input)).rejects.toThrow('persistence_failed');
  expect(f.execute).not.toHaveBeenCalled();
  expect(f.spans.every(s => s.end)).toBe(true);
});
it('reports context shape instead of the full message history on every model request', async () => {
  const f = fixture();
  f.input.history = [{ role: 'user', content: 'Earlier question about a private document body', timestamp: 1 }];
  provider.stream.mockImplementationOnce(() => response([{ type: 'text', text: 'Answer' }]));
  await new PiAgentEngine().execute(f.input);
  const input = f.spans.find(s => s.start.kind === 'model')!.start.input as Record<string, unknown>;
  expect(JSON.stringify(input)).not.toContain('private document body');
  expect(input).toMatchObject({ messageCount: 2, toolCount: 1, latestMessage: { role: 'user' } });
  expect(input.systemPromptCharacters).toBeGreaterThan(0);
  expect(input.contextCharacters).toBeGreaterThan(0);
});
it('compacts older tool payloads before the request but never an unresolved failure', async () => {
  const f = fixture();
  const usage = {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
  const call = (id: string, args: Record<string, unknown>) => ({
    role: 'assistant' as const,
    content: [{ type: 'toolCall' as const, id, name: 'read', arguments: args }],
    api: 'openai-responses' as const,
    provider: 'openai' as const,
    model: 'test',
    timestamp: 1,
    stopReason: 'toolUse' as const,
    usage,
  });
  const read = (toolCallId: string, value: unknown, isError = false) => ({
    role: 'toolResult' as const,
    toolCallId,
    toolName: 'read',
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
    isError,
    timestamp: 1,
  });
  f.input.history = [
    { role: 'user', content: 'Write it', timestamp: 1 },
    call('old', { id: 'doc', documentId: 'doc-1', body: 'x'.repeat(30000) }),
    read('old', { documentId: 'doc-1', revision: 16, text: 'y'.repeat(20000) }),
    call('mid', { id: 'doc' }),
    read('mid', { documentId: 'doc-1', revision: 16, text: 'z'.repeat(20000) }),
    call('bad', { id: 'doc' }),
    read(
      'bad',
      { error: { code: 'content_invalid', retryable: true, detail: { issues: [{ code: 'invalid_structure' }] } } },
      true,
    ),
  ];
  provider.stream.mockImplementationOnce(() => response([{ type: 'text', text: 'Answer' }]));
  await new PiAgentEngine().execute(f.input);
  const messages = provider.stream.mock.calls[0]![1].messages as Array<{
    role: string;
    toolCallId?: string;
    content: Array<{ type: string; id?: string; text?: string; arguments?: Record<string, unknown> }>;
  }>;
  const text = (index: number) => messages[index]!.content[0]!.text ?? '';
  expect(text(2)).not.toContain('yyyy');
  expect(JSON.parse(text(2))).toMatchObject({
    compacted: expect.any(String),
    tool: 'read',
    documentId: 'doc-1',
    revision: 16,
  });
  expect(messages[1]!.content[0]!.arguments).toMatchObject({
    compacted: expect.any(String),
    tool: 'read',
    documentId: 'doc-1',
  });
  expect(JSON.stringify(messages[1]!.content[0]!.arguments)).not.toContain('xxxx');
  // The recent window and every unresolved failure stay verbatim.
  expect(text(4)).toContain('zzzz');
  expect(text(6)).toContain('invalid_structure');
  expect(messages.filter(message => message.role === 'toolResult').map(message => message.toolCallId)).toEqual(
    messages.flatMap(message =>
      message.role === 'assistant' ? message.content.filter(part => part.type === 'toolCall').map(part => part.id) : [],
    ),
  );
});
it('stops a repeated identical tool failure and keeps the evidence on the span', async () => {
  const f = fixture();
  f.execute.mockImplementation(async () => {
    throw new AgentToolFailure('revision_conflict', { expected: 17, provided: 16 });
  });
  provider.stream
    .mockImplementationOnce(() =>
      response([{ type: 'toolCall', id: 'c1', name: 'read', arguments: { id: 'doc' } }], 'toolUse'),
    )
    .mockImplementationOnce(() =>
      response([{ type: 'toolCall', id: 'c2', name: 'read', arguments: { id: 'doc' } }], 'toolUse'),
    )
    .mockImplementationOnce(() => response([{ type: 'text', text: 'Stopped' }]));
  await new PiAgentEngine().execute(f.input);
  const failures = f.emit.mock.calls.filter(
    ([type, payload]) => type === 'tool_status' && (payload as { status: string }).status === 'failed',
  );
  expect(failures.map(([, payload]) => (payload as { retryable: boolean }).retryable)).toEqual([true, false]);
  expect(failures[1]![1]).toMatchObject({
    errorCode: 'revision_conflict',
    failureDetail: { expected: 17, provided: 16, repeatedFailures: 2 },
  });
  const sent = provider.stream.mock.calls[2]![1].messages as Array<{
    toolCallId?: string;
    content: Array<{ text?: string }>;
  }>;
  expect(sent.find(message => message.toolCallId === 'c2')!.content[0]!.text).toMatch(/Stop retrying/);
  expect(
    f.spans
      .filter(s => s.start.kind === 'tool')
      .every(s => s.end?.errorFacts?.expected === 17 && s.end.errorFacts.provided === 16),
  ).toBe(true);
  expect(f.spans.filter(s => s.start.kind === 'tool')[1]!.end?.errorFacts).toMatchObject({ repeatedFailures: 2 });
});
it.each([{}, { id: 'ok', extra: 'private-value' }])(
  'normalizes Pi schema rejection for model, checkpoint and repeated guard: %j',
  async args => {
    const f = fixture();
    provider.stream
      .mockImplementationOnce(() =>
        response([{ type: 'toolCall', id: 'bad1', name: 'read', arguments: args }], 'toolUse'),
      )
      .mockImplementationOnce(() =>
        response([{ type: 'toolCall', id: 'bad2', name: 'read', arguments: args }], 'toolUse'),
      )
      .mockImplementationOnce(() => response([{ type: 'text', text: 'Stopped' }]));
    await new PiAgentEngine().execute(f.input);
    expect(f.execute).not.toHaveBeenCalled();
    const context = provider.stream.mock.calls[2]?.[1];
    const errors = context.messages
      .filter((m: any) => m.role === 'toolResult')
      .map((m: any) => JSON.parse(m.content[0].text).error);
    expect(errors[0]).toMatchObject({ code: 'invalid_arguments', detail: { issues: expect.any(Array) } });
    expect(errors[1]).toMatchObject({ retryable: false, detail: { repeatedFailures: 2 } });
    expect(JSON.stringify(errors)).not.toContain('private-value');
    const saved = vi.mocked(f.input.checkpoint).mock.calls.at(-1)?.[0] as any[];
    expect(JSON.parse(saved.filter(m => m.role === 'toolResult').at(-1).content[0].text).error.retryable).toBe(false);
  },
);
