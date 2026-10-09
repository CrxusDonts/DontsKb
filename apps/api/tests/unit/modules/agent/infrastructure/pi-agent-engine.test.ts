import { randomBytes } from 'node:crypto';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { type AssistantMessage, createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import { Harness, MemoryStorage } from '@earendil-works/pi-durable';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AgentEngine } from '../../../../../src/modules/agent/application/agent-engine';
import type {
  AgentObservationEnd,
  AgentObservationStart,
} from '../../../../../src/modules/agent/application/agent-observer';
import { PiAgentEngine, type PiStorageProvider } from '../../../../../src/modules/agent/infrastructure/pi-agent-engine';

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
  stream.push({ type: 'start', partial: structuredClone(partial) });
  stream.push({ type: 'text_start', contentIndex: 0, partial: structuredClone(partial) });
  partial.content[0]!.text = text;
  stream.push({ type: 'text_delta', contentIndex: 0, delta: text, partial });
  stream.push({ type: 'text_end', contentIndex: 0, content: text, partial });
  stream.push({ type: 'done', reason: 'stop', message });
  stream.end(message);
  return stream;
}

class MemorySessions implements PiStorageProvider {
  private readonly stores = new Map<string, MemoryStorage>();
  async open(conversationId: string) {
    let store = this.stores.get(conversationId);
    if (!store) {
      store = new MemoryStorage();
      // Each open owns a facade; closing it leaves the fixture's persistent backing state.
      this.stores.set(conversationId, store);
    }
    return new Proxy(store, {
      get(target, key) {
        if (key === 'close') return async () => {};
        const value = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  }
}

function fixture(sessionProvider: PiStorageProvider = new MemorySessions()) {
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

it('runs through Durable Harness and persists the conversation transcript for the next run', async () => {
  const f = fixture();
  provider.stream.mockImplementationOnce(() => response('First')).mockImplementationOnce(() => response('Second'));

  await f.engine.execute(f.input);
  await f.engine.execute({ ...f.input, runId: '00000000-0000-7000-8000-000000000002', prompt: 'Continue' });

  expect(provider.stream).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(provider.stream.mock.calls[0]![1].messages)).toContain('load_work_method');
  expect(JSON.stringify(provider.stream.mock.calls[1]![1].messages)).toContain('First');
  expect(f.emit).toHaveBeenCalledWith('assistant_message', { text: 'Second' });
});

it('uses onYield continuation to repair an incomplete result in the same durable submission', async () => {
  const f = fixture();
  f.input.checkResult = vi.fn().mockResolvedValueOnce('请补齐引用。').mockResolvedValueOnce(undefined);
  provider.stream.mockImplementationOnce(() => response('Draft')).mockImplementationOnce(() => response('Final'));

  await f.engine.execute(f.input);

  expect(provider.stream).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(provider.stream.mock.calls[1]![1].messages)).toContain('请补齐引用。');
  expect(f.input.checkResult).toHaveBeenCalledTimes(2);
});

it('validates only the current submission even when older inputs have the same prompt', async () => {
  const f = fixture();
  provider.stream
    .mockImplementationOnce(() => response('Earlier answer'))
    .mockImplementationOnce(() => response('Current answer'));
  await f.engine.execute(f.input);
  const validate = vi.fn(async (_messages: unknown[]) => undefined);

  await f.engine.execute({ ...f.input, runId: 'second-run', checkResult: validate });

  const messages = validate.mock.calls[0]?.[0];
  expect(JSON.stringify(messages)).not.toContain('Earlier answer');
  expect(JSON.stringify(messages)).toContain('Current answer');
  expect((messages as unknown as { role: string }[]).filter(message => message.role === 'user')).toHaveLength(1);
});

it('retains current verified tool results when the model context has compacted them away', async () => {
  const open = Harness.open.bind(Harness);
  const spy = vi.spyOn(Harness, 'open').mockImplementation(async (...args) => {
    const harness = await open(...args);
    const root = harness.root.bind(harness);
    vi.spyOn(harness, 'root').mockImplementation(async context => {
      const conversation = await root(context);
      vi.spyOn(conversation, 'context').mockResolvedValue({
        head: undefined,
        entries: [],
        contributions: [],
        messages: [
          {
            role: 'user',
            content: 'Compacted model context; raw evidence is outside the active head.',
            timestamp: Date.now(),
          },
        ],
      });
      return conversation;
    });
    return harness;
  });
  try {
    const f = fixture();
    const validate = vi.fn(async (_messages: unknown[]) => undefined);
    f.input.checkResult = validate;
    f.input.tools = [
      {
        name: 'cite_document_block',
        description: 'Read a verified synthetic citation.',
        properties: {},
        required: [],
        replay: 'safe',
        execute: async () => ({
          sources: [{ documentId: 'synthetic-document', url: '/documents/synthetic-document?block=synthetic-block' }],
        }),
      },
    ];
    const call = await response('').result();
    call.stopReason = 'toolUse';
    call.content = [{ type: 'toolCall', id: 'cite-call', name: 'cite_document_block', arguments: {} }];
    provider.stream
      .mockImplementationOnce(() => {
        const stream = createAssistantMessageEventStream();
        stream.push({ type: 'done', reason: 'toolUse', message: call });
        stream.end(call);
        return stream;
      })
      .mockImplementationOnce(() => response('Delivered answer'));

    await f.engine.execute(f.input);

    const messages = validate.mock.calls[0]?.[0];
    expect(JSON.stringify(messages)).toContain('/documents/synthetic-document?block=synthetic-block');
    expect(JSON.stringify(messages)).toContain('Read');
    expect(JSON.stringify(messages)).not.toContain('Compacted model context');
  } finally {
    spy.mockRestore();
  }
});

it('publishes only the final answer after an in-run repair turn', async () => {
  const f = fixture();
  f.input.checkResult = vi.fn().mockResolvedValueOnce('请补齐引用。').mockResolvedValueOnce(undefined);
  provider.stream
    .mockImplementationOnce(() => streamedResponse('I will inspect the draft first.'))
    .mockImplementationOnce(() => streamedResponse('这是核对后的最终回答。'));

  await f.engine.execute(f.input);

  const updates = f.emit.mock.calls.filter(([type]) => ['text_delta', 'text_replace'].includes(type));
  expect(updates.some(([, payload]) => payload.text === 'I will inspect the draft first.')).toBe(true);
  expect(updates.some(([, payload]) => payload.text === '这是核对后的最终回答。')).toBe(true);
  expect(f.emit.mock.calls.some(([type, payload]) => type === 'response_phase' && payload.phase === 'repairing')).toBe(
    true,
  );
  expect(f.emit.mock.calls.filter(([type]) => type === 'assistant_message')).toEqual([
    ['assistant_message', { text: '这是核对后的最终回答。' }],
  ]);
});

it.each(['text_delta', 'text_end'] as const)(
  'streams real text from %s while the provider has not finished the submission',
  async updateType => {
    const f = fixture();
    const message = await response('真实片段').result();
    const stream = createAssistantMessageEventStream();
    const partial = { ...message, content: [{ type: 'text' as const, text: '' }], stopReason: 'pending' as const };
    provider.stream.mockImplementationOnce(() => stream);
    const execution = f.engine.execute(f.input);
    try {
      await vi.waitFor(() => expect(provider.stream).toHaveBeenCalled());
      stream.push({ type: 'start', partial: structuredClone(partial) });
      stream.push({ type: 'text_start', contentIndex: 0, partial: structuredClone(partial) });
      await vi.waitFor(() => expect(f.emit.mock.calls.some(([type]) => type === 'model_status')).toBe(true));
      partial.content[0]!.text = '真实片段';
      if (updateType === 'text_delta') stream.push({ type: 'text_delta', contentIndex: 0, delta: '真实片段', partial });
      else stream.push({ type: 'text_end', contentIndex: 0, content: '真实片段', partial });
      await vi.waitFor(() =>
        expect(f.emit.mock.calls.filter(([type]) => type === 'text_delta')).toEqual([
          ['text_delta', { text: '真实片段' }],
        ]),
      );
      expect(f.emit.mock.calls.some(([type]) => type === 'assistant_message')).toBe(false);
    } finally {
      stream.push({ type: 'done', reason: 'stop', message });
      stream.end(message);
      await execution;
    }
    expect(f.emit.mock.calls.filter(([type]) => type === 'assistant_message')).toEqual([
      ['assistant_message', { text: '真实片段' }],
    ]);
  },
);

it('restores the full generation after a slow watcher overflows and keeps it when cancelled', async () => {
  const sessions = new MemorySessions();
  const backing = await sessions.open('conversation');
  const f = fixture(sessions);
  const controller = new AbortController();
  f.input.signal = controller.signal;
  const message = await response('').result();
  const partial = { ...message, content: [{ type: 'text' as const, text: '' }], stopReason: 'pending' as const };
  let release = () => {};
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  f.emit.mockImplementation(async type => {
    if (type === 'model_status') await gate;
  });
  let stream!: ReturnType<typeof createAssistantMessageEventStream>;
  provider.stream.mockImplementationOnce((_model, _context, options) => {
    stream = hangUntilAborted(message, options.signal);
    return stream;
  });
  const execution = f.engine.execute(f.input);
  const rejected = expect(execution).rejects.toBeTruthy();
  try {
    await vi.waitFor(() => expect(provider.stream).toHaveBeenCalled());
    stream.push({ type: 'start', partial: structuredClone(partial) });
    partial.content[0]!.text = '开始';
    stream.push({ type: 'text_delta', contentIndex: 0, delta: '开始', partial: structuredClone(partial) });
    await vi.waitFor(() => expect(f.emit.mock.calls.some(([type]) => type === 'model_status')).toBe(true));
    const conversation = (await backing.scanConversations({}, 10, undefined, BACKGROUND_CONTEXT)).items[0]!;
    const live = await backing.findDocument(
      { kind: 'pi.live', scope: { kind: 'conversation', conversationId: conversation.id } },
      'current',
      BACKGROUND_CONTEXT,
    );
    // Pi retains 100 committed frames behind a blocked listener; observe each
    // committed partial so these updates really exercise its overflow branch.
    for (let index = 0; index < 105; index++) {
      partial.content[0]!.text += '字';
      const text = partial.content[0]!.text;
      stream.push({ type: 'text_delta', contentIndex: 0, delta: '字', partial: structuredClone(partial) });
      await vi.waitFor(
        async () => {
          const stored = await backing.document(live!.id, 'current', BACKGROUND_CONTEXT);
          expect(stored?.value).toMatchObject({ generation: { message: { content: [{ type: 'text', text }] } } });
        },
        { interval: 10, timeout: 1000 },
      );
    }
    release();
    const emittedText = () =>
      f.emit.mock.calls.reduce(
        (text, [type, payload]) =>
          type === 'text_replace' ? String(payload.text) : type === 'text_delta' ? text + String(payload.text) : text,
        '',
      );
    await vi.waitFor(() => expect(emittedText()).toBe(partial.content[0]!.text));
    expect(f.emit.mock.calls.filter(([type]) => type === 'conversation_snapshot').length).toBeGreaterThan(1);
    message.content = structuredClone(partial.content);
    controller.abort('user');
    await rejected;
    expect(emittedText()).toBe(partial.content[0]!.text);
    expect(f.emit.mock.calls.some(([type]) => type === 'assistant_message')).toBe(false);
  } finally {
    release();
    controller.abort('user');
    await rejected;
  }
}, 30000);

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

it('recovers an input that Durable already answered before the caller lost its response', async () => {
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

it('reserves budgets and checks ownership before every model and tool execution', async () => {
  const f = fixture();
  const budgets: string[] = [];
  let checks = 0;
  const invocations: string[] = [];
  f.input.check = async () => {
    checks++;
  };
  f.input.reserveBudget = async kind => {
    budgets.push(kind);
  };
  f.input.tools = [
    {
      name: 'read_fact',
      description: 'Read fact',
      properties: {},
      required: [],
      replay: 'safe',
      execute: async (_args, execution) => {
        invocations.push(execution!.invocationId);
        return { fact: 'durable' };
      },
    },
  ];
  const toolStream = response('');
  const toolMessage = await toolStream.result();
  toolMessage.content = [{ type: 'toolCall', id: 'read-call', name: 'read_fact', arguments: {} }];
  toolMessage.stopReason = 'toolUse';
  const call = createAssistantMessageEventStream();
  call.push({ type: 'done', reason: 'toolUse', message: toolMessage });
  call.end(toolMessage);
  provider.stream.mockImplementationOnce(() => call).mockImplementationOnce(() => response('Read fact'));

  await f.engine.execute(f.input);

  expect(budgets).toEqual(['model', 'tool', 'model']);
  expect(checks).toBeGreaterThanOrEqual(3);
  expect(invocations).toHaveLength(1);
  expect(invocations[0]).toMatch(/^conversation:\d+$/);
  expect(f.emit).toHaveBeenCalledWith(
    'tool_status',
    expect.objectContaining({ name: 'read_fact', status: 'completed' }),
  );
});

it('fails the application run when Durable reports a completion-hook error', async () => {
  const f = fixture();
  f.input.checkResult = async () => {
    throw new Error('completion persistence failed');
  };
  provider.stream.mockImplementationOnce(() => response('Unchecked'));

  await expect(f.engine.execute(f.input)).rejects.toThrow('completion persistence failed');
  expect(f.emit.mock.calls.some(([type]) => type === 'assistant_message')).toBe(false);
});

it('persists visible tool commentary with its model round while keeping thinking and repair drafts out', async () => {
  const f = fixture();
  f.input.tools = [
    {
      name: 'read_fact',
      description: 'Read',
      properties: {},
      required: [],
      replay: 'safe',
      execute: async () => ({ fact: 'durable' }),
    },
  ];
  const message = await response('').result();
  message.content = [
    { type: 'thinking', thinking: 'private reasoning' },
    { type: 'text', text: '先读取相关资料。' },
    { type: 'toolCall', id: 'read-call', name: 'read_fact', arguments: {} },
  ];
  message.stopReason = 'toolUse';
  const call = createAssistantMessageEventStream();
  call.push({ type: 'done', reason: 'toolUse', message });
  call.end(message);
  f.input.checkResult = vi.fn().mockResolvedValueOnce('修正答案').mockResolvedValueOnce(undefined);
  provider.stream
    .mockImplementationOnce(() => call)
    .mockImplementationOnce(() => response('候选答案'))
    .mockImplementationOnce(() => response('最终答案'));
  await f.engine.execute(f.input);
  const commentary = f.emit.mock.calls.filter(([type, payload]) => type === 'model_status' && payload.commentary);
  expect(commentary).toHaveLength(1);
  expect(commentary[0]![1]).toMatchObject({ commentary: '先读取相关资料。', turnIndex: 1 });
  expect(JSON.stringify(commentary)).not.toContain('private reasoning');
  expect(JSON.stringify(commentary)).not.toContain('候选答案');
  expect(
    f.emit.mock.calls.find(([type, payload]) => type === 'tool_status' && payload.status === 'running')?.[1],
  ).toMatchObject({ turnIndex: 1 });
});

it('does not request the model after trusted task context fails', async () => {
  const f = fixture();
  f.input.taskContext = async () => {
    throw new Error('trusted state unavailable');
  };
  provider.stream.mockImplementationOnce(() => response('Untrusted'));

  await expect(f.engine.execute(f.input)).rejects.toThrow('trusted state unavailable');
  expect(provider.stream).not.toHaveBeenCalled();
});

function hangUntilAborted(message: AssistantMessage, signal: AbortSignal) {
  const stream = createAssistantMessageEventStream();
  signal.addEventListener(
    'abort',
    () => {
      const aborted = { ...message, stopReason: 'aborted' as const };
      stream.push({ type: 'error', reason: 'aborted', error: aborted });
      stream.end(aborted);
    },
    { once: true },
  );
  return stream;
}

it('resumes the same admitted input after the host disconnects without appending it twice', async () => {
  const f = fixture();
  const host = new AbortController();
  f.input.signal = host.signal;
  const message = await response('Interrupted').result();
  provider.stream.mockImplementationOnce((_model, _context, options) => hangUntilAborted(message, options.signal));
  const abandoned = f.engine.execute(f.input);
  const rejected = expect(abandoned).rejects.toBeTruthy();
  await vi.waitFor(() => expect(provider.stream).toHaveBeenCalledTimes(1));
  host.abort('host');
  await rejected;
  provider.stream.mockImplementationOnce(() => response('Recovered'));

  await f.engine.execute({ ...f.input, signal: new AbortController().signal });

  const messages = provider.stream.mock.calls[1]![1].messages as Array<{ role: string; content: unknown }>;
  expect(messages.filter(message => message.role === 'user' && message.content === 'Read')).toHaveLength(1);
  expect(f.emit).toHaveBeenCalledWith('assistant_message', { text: 'Recovered' });
});

it('settles a user cancellation instead of resuming the cancelled input', async () => {
  const f = fixture();
  const controller = new AbortController();
  f.input.signal = controller.signal;
  const message = await response('Interrupted').result();
  provider.stream.mockImplementationOnce((_model, _context, options) => hangUntilAborted(message, options.signal));
  const execution = f.engine.execute(f.input);
  const rejected = expect(execution).rejects.toBeTruthy();
  await vi.waitFor(() => expect(provider.stream).toHaveBeenCalledTimes(1));
  controller.abort('user');
  await rejected;

  await expect(f.engine.execute({ ...f.input, signal: new AbortController().signal })).rejects.toThrow();

  expect(provider.stream).toHaveBeenCalledTimes(1);
  expect(f.emit.mock.calls.some(([type]) => type === 'assistant_message')).toBe(false);
});

it.each([
  { replay: 'safe' as const, calls: 2 },
  { replay: 'never' as const, calls: 1 },
])('honors $replay replay policy and stable invocation identity after host loss', async ({ replay, calls }) => {
  const f = fixture();
  const host = new AbortController();
  f.input.signal = host.signal;
  const invocations: string[] = [];
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  f.input.tools = [
    {
      name: 'read_fact',
      description: 'Read fact',
      properties: {},
      required: [],
      replay,
      execute: async (_args, execution) => {
        invocations.push(execution!.invocationId);
        if (invocations.length === 1) await gate;
        return { fact: 'durable' };
      },
    },
  ];
  const toolMessage = await response('').result();
  toolMessage.content = [{ type: 'toolCall', id: 'read-call', name: 'read_fact', arguments: {} }];
  toolMessage.stopReason = 'toolUse';
  const call = createAssistantMessageEventStream();
  call.push({ type: 'done', reason: 'toolUse', message: toolMessage });
  call.end(toolMessage);
  provider.stream.mockImplementationOnce(() => call);
  const abandoned = f.engine.execute(f.input);
  const rejected = expect(abandoned).rejects.toBeTruthy();
  await vi.waitFor(() => expect(invocations).toHaveLength(1));
  host.abort('host');
  release();
  await rejected;
  provider.stream.mockImplementationOnce(() => response('Recovered tool'));

  await f.engine.execute({ ...f.input, signal: new AbortController().signal });

  expect(invocations).toHaveLength(calls);
  if (replay === 'safe') expect(invocations[1]).toBe(invocations[0]);
  expect(invocations[0]).toMatch(/^conversation:\d+$/);
  expect(f.emit).toHaveBeenCalledWith('assistant_message', { text: 'Recovered tool' });
});

it('stops immediately when a tool budget reservation fails', async () => {
  const f = fixture();
  let executed = false;
  f.input.reserveBudget = async kind => {
    if (kind === 'tool') throw new Error('tool budget exhausted');
  };
  f.input.tools = [
    {
      name: 'read_fact',
      description: 'Read fact',
      properties: {},
      required: [],
      replay: 'safe',
      execute: async () => {
        executed = true;
        return { fact: 'durable' };
      },
    },
  ];
  const toolMessage = await response('').result();
  toolMessage.content = [{ type: 'toolCall', id: 'read-call', name: 'read_fact', arguments: {} }];
  toolMessage.stopReason = 'toolUse';
  const call = createAssistantMessageEventStream();
  call.push({ type: 'done', reason: 'toolUse', message: toolMessage });
  call.end(toolMessage);
  provider.stream.mockImplementationOnce(() => call).mockImplementationOnce(() => response('Must not continue'));

  await expect(f.engine.execute(f.input)).rejects.toThrow('tool budget exhausted');

  expect(executed).toBe(false);
  expect(provider.stream).toHaveBeenCalledTimes(1);
});

it('keeps safe structured tool failures readable by the model and application events', async () => {
  const f = fixture();
  f.input.tools = [
    {
      name: 'read_fact',
      description: 'Read fact',
      properties: {},
      required: [],
      replay: 'safe',
      execute: async () => {
        const error = new Error('private backend diagnostic');
        error.name = 'RevisionConflictError';
        throw error;
      },
    },
  ];
  const toolMessage = await response('').result();
  toolMessage.content = [{ type: 'toolCall', id: 'read-call', name: 'read_fact', arguments: {} }];
  toolMessage.stopReason = 'toolUse';
  const call = createAssistantMessageEventStream();
  call.push({ type: 'done', reason: 'toolUse', message: toolMessage });
  call.end(toolMessage);
  provider.stream.mockImplementationOnce(() => call).mockImplementationOnce(() => response('Read again'));

  await f.engine.execute(f.input);

  expect(f.emit).toHaveBeenCalledWith(
    'tool_status',
    expect.objectContaining({ status: 'failed', failureCode: 'revision_conflict' }),
  );
  const messages = JSON.stringify(provider.stream.mock.calls[1]![1].messages);
  expect(messages).toContain('revision_conflict');
  expect(messages).not.toContain('private backend diagnostic');
});

it.each([{ feedback: '补齐材料。' }, { feedback: undefined }])(
  'preserves a persisted completion decision and validates changed answers after host loss ($feedback)',
  async ({ feedback }) => {
    const host = new AbortController();
    const memories = new MemorySessions();
    let interrupt = true;
    const sessions: PiStorageProvider = {
      async open(conversationId) {
        const backing = await memories.open(conversationId);
        return new Proxy(backing, {
          get(target, key) {
            if (key === 'commit')
              return async (
                writes: Parameters<MemoryStorage['commit']>[0],
                context: Parameters<MemoryStorage['commit']>[1],
              ) => {
                const seq = await target.commit(writes, context);
                if (
                  interrupt &&
                  writes.some(
                    write =>
                      write.type === 'task' &&
                      Object.keys(write.value.memos ?? {}).some(key => key.startsWith('dontskb.boundary')),
                  )
                ) {
                  interrupt = false;
                  host.abort('host');
                  await new Promise(resolve => setTimeout(resolve, 0));
                }
                return seq;
              };
            const value = Reflect.get(target, key);
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
      },
    };
    const f = fixture(sessions);
    f.input.signal = host.signal;
    f.input.checkResult = vi.fn().mockResolvedValueOnce(feedback).mockResolvedValueOnce(undefined);
    provider.stream.mockImplementationOnce(() => response('Draft'));
    await expect(f.engine.execute(f.input)).rejects.toBeTruthy();
    provider.stream
      .mockImplementationOnce(() => response('Recovered draft'))
      .mockImplementationOnce(() => response('Final'));

    await f.engine.execute({ ...f.input, signal: new AbortController().signal });

    expect(f.input.checkResult).toHaveBeenCalledTimes(2);
    expect(f.emit).toHaveBeenCalledWith('assistant_message', { text: 'Final' });
    expect(JSON.stringify(provider.stream.mock.calls[2]![1].messages)).toContain(feedback ?? 'answer changed');
  },
);

it('aborts an older orphan before using the replacement run budgets and prompt', async () => {
  const f = fixture();
  const host = new AbortController();
  const budgets: string[] = [];
  f.input.signal = host.signal;
  f.input.reserveBudget = async kind => {
    budgets.push(kind);
  };
  const message = await response('Interrupted').result();
  provider.stream.mockImplementationOnce((_model, _context, options) => hangUntilAborted(message, options.signal));
  const abandoned = f.engine.execute(f.input);
  const rejected = expect(abandoned).rejects.toBeTruthy();
  await vi.waitFor(() => expect(provider.stream).toHaveBeenCalledTimes(1));
  host.abort('host');
  await rejected;
  budgets.length = 0;
  provider.stream.mockImplementationOnce(() => response('Replacement'));

  await f.engine.execute({
    ...f.input,
    runId: 'replacement-run',
    prompt: 'New request',
    signal: new AbortController().signal,
  });

  expect(budgets).toEqual(['model']);
  expect(provider.stream).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(provider.stream.mock.calls[1]![1].messages)).toContain('New request');
  expect(f.emit).toHaveBeenCalledWith('assistant_message', { text: 'Replacement' });
});

it('revalidates an input after a completion-hook failure instead of recovering an unchecked answer', async () => {
  const f = fixture();
  f.input.checkResult = async () => {
    throw new Error('completion persistence failed');
  };
  provider.stream.mockImplementationOnce(() => response('Unchecked'));
  await expect(f.engine.execute(f.input)).rejects.toThrow('completion persistence failed');
  const validate = vi.fn(async () => undefined);
  provider.stream.mockImplementationOnce(() => response('Validated'));

  await f.engine.execute({ ...f.input, checkResult: validate });

  expect(validate).toHaveBeenCalledTimes(1);
  expect(f.emit).toHaveBeenCalledWith('assistant_message', { text: 'Validated' });
  expect(f.emit.mock.calls.filter(([type]) => type === 'assistant_message')).toEqual([
    ['assistant_message', { text: 'Validated' }],
  ]);
});
