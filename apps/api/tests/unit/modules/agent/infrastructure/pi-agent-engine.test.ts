import { randomBytes } from 'node:crypto';
import { MemorySessionRepo, type Session, TODO_CONTEXT } from '@earendil-works/pi-agent-core';
import { type AssistantMessage, createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AgentEngine } from '../../../../../src/modules/agent/application/agent-engine';
import type {
  AgentObservationEnd,
  AgentObservationStart,
} from '../../../../../src/modules/agent/application/agent-observer';
import { PiAgentEngine, type PiSessionProvider } from '../../../../../src/modules/agent/infrastructure/pi-agent-engine';

const provider = vi.hoisted(() => ({ stream: vi.fn() }));
vi.mock('@earendil-works/pi-ai/api/openai-responses', () => ({ streamSimple: provider.stream }));

function response(text: string) {
  const message: AssistantMessage = {
    role: 'assistant',
    content: [{ type: 'text', text }],
    api: 'openai-responses',
    provider: 'dontskb',
    model: 'test',
    timestamp: Date.now(),
    stopReason: 'stop',
    usage: {
      input: 10,
      output: 2,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 12,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
  };
  const stream = createAssistantMessageEventStream();
  stream.push({ type: 'start', partial: { ...message, content: [], stopReason: 'pending' } });
  stream.push({ type: 'done', reason: 'stop', message });
  stream.end(message);
  return stream;
}

function streamedResponse(text: string) {
  const message: AssistantMessage = {
    role: 'assistant',
    content: [{ type: 'text', text }],
    api: 'openai-responses',
    provider: 'dontskb',
    model: 'test',
    timestamp: Date.now(),
    stopReason: 'stop',
    usage: {
      input: 10,
      output: 2,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 12,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
  };
  const partial = { ...message, content: [{ type: 'text' as const, text: '' }], stopReason: 'pending' as const };
  const stream = createAssistantMessageEventStream();
  stream.push({ type: 'start', partial });
  stream.push({ type: 'text_start', contentIndex: 0, partial });
  partial.content[0]!.text = text;
  stream.push({ type: 'text_delta', contentIndex: 0, delta: text, partial });
  stream.push({ type: 'text_end', contentIndex: 0, content: text, partial });
  stream.push({ type: 'done', reason: 'stop', message });
  stream.end(message);
  return stream;
}

class MemorySessions implements PiSessionProvider {
  private readonly repo = new MemorySessionRepo();
  private readonly sessions = new Map<string, Session['metadata']>();
  async open(conversationId: string) {
    const metadata = this.sessions.get(conversationId);
    if (metadata) return this.repo.open(metadata, TODO_CONTEXT);
    const session = await this.repo.create({ id: conversationId }, TODO_CONTEXT);
    this.sessions.set(conversationId, session.metadata);
    return session;
  }
}

function fixture(sessionProvider = new MemorySessions()) {
  const spans: Array<{ start: AgentObservationStart; end: AgentObservationEnd | undefined }> = [];
  const emit = vi.fn(async (_type: string, _payload: Record<string, unknown>) => {});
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
    reserveBudget: async () => {},
    taskContext: async () => ({ taskId: 'task', goalRevision: 1, artifacts: [] }),
    prompt: 'Read',
    tools: [],
    conversationId: 'conversation',
    runId: '00000000-0000-7000-8000-000000000001',
    leaseOwner: 'test-owner',
    fencingToken: 1,
    traceId: 'a'.repeat(32),
    parentSpanId: 'b'.repeat(16),
    signal: new AbortController().signal,
    emit,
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
  return { engine: new PiAgentEngine(sessionProvider), input, emit, spans };
}

beforeEach(() => provider.stream.mockReset());

it('runs through AgentHarness and persists the lane transcript for the next run', async () => {
  const f = fixture();
  provider.stream.mockImplementationOnce(() => response('First')).mockImplementationOnce(() => response('Second'));

  await f.engine.execute(f.input);
  await f.engine.execute({ ...f.input, runId: '00000000-0000-7000-8000-000000000002', prompt: 'Continue' });

  expect(provider.stream).toHaveBeenCalledTimes(2);
  expect(provider.stream.mock.calls[0]![1].tools.map((tool: { name: string }) => tool.name)).toContain(
    'load_work_method',
  );
  expect(JSON.stringify(provider.stream.mock.calls[1]![1].messages)).toContain('First');
  expect(f.emit).toHaveBeenCalledWith('assistant_message', { text: 'Second' });
});

it('uses before_run_end follow-up to repair an incomplete result in the same durable operation', async () => {
  const f = fixture();
  f.input.checkResult = vi.fn().mockResolvedValueOnce('请补齐引用。').mockResolvedValueOnce(undefined);
  provider.stream.mockImplementationOnce(() => response('Draft')).mockImplementationOnce(() => response('Final'));

  await f.engine.execute(f.input);

  expect(provider.stream).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(provider.stream.mock.calls[1]![1].messages)).toContain('请补齐引用。');
  expect(f.input.checkResult).toHaveBeenCalledTimes(2);
});

it('publishes only the final answer after an in-run repair turn', async () => {
  const f = fixture();
  f.input.checkResult = vi.fn().mockResolvedValueOnce('请补齐引用。').mockResolvedValueOnce(undefined);
  provider.stream
    .mockImplementationOnce(() => streamedResponse('I will inspect the draft first.'))
    .mockImplementationOnce(() => streamedResponse('这是核对后的最终回答。'));

  await f.engine.execute(f.input);

  expect(f.emit.mock.calls.filter(([type]) => type === 'text_delta')).toEqual([
    ['text_delta', { text: '这是核对后的最终回答。' }],
  ]);
  expect(f.emit.mock.calls.filter(([type]) => type === 'assistant_message')).toEqual([
    ['assistant_message', { text: '这是核对后的最终回答。' }],
  ]);
});

it('refreshes trusted task and artifact metadata for the repair turn after context reduction', async () => {
  const f = fixture();
  f.input.taskContext = vi
    .fn()
    .mockResolvedValueOnce({ task: { goal: '研究目标', goalRevision: 2 }, artifacts: [] })
    .mockResolvedValue({
      task: { goal: '研究目标', goalRevision: 2 },
      artifacts: [{ id: 'artifact', revision: 2, title: '压缩后材料', size: 120 }],
    });
  f.input.checkResult = vi.fn().mockResolvedValueOnce('继续读取材料。').mockResolvedValueOnce(undefined);
  provider.stream.mockImplementationOnce(() => response('Draft')).mockImplementationOnce(() => response('Final'));

  await f.engine.execute(f.input);

  expect(JSON.stringify(provider.stream.mock.calls[0]![1])).toContain('研究目标');
  expect(JSON.stringify(provider.stream.mock.calls[1]![1])).toContain('压缩后材料');
});

it('continues an operation that Pi already admitted before the caller lost its response', async () => {
  const sessions = new MemorySessions();
  const f = fixture(sessions);
  provider.stream.mockImplementationOnce(() => response('Recovered'));

  await f.engine.execute(f.input);
  await f.engine.execute(f.input);

  expect(provider.stream).toHaveBeenCalledTimes(1);
  expect(f.emit).toHaveBeenCalledWith('assistant_message', { text: 'Recovered' });
});

it('injects image bytes for the current run without persisting them in later transcript context', async () => {
  const f = fixture();
  f.input.images = [{ assetId: 'asset-1', data: 'private-image-bytes', mimeType: 'image/png' }];
  provider.stream.mockImplementationOnce(() => response('Seen')).mockImplementationOnce(() => response('Later'));

  await f.engine.execute(f.input);
  await f.engine.execute({ ...f.input, images: [], runId: '00000000-0000-7000-8000-000000000004', prompt: 'Later' });

  expect(JSON.stringify(provider.stream.mock.calls[0]![1].messages)).toContain('private-image-bytes');
  expect(JSON.stringify(provider.stream.mock.calls[1]![1].messages)).not.toContain('private-image-bytes');
});
