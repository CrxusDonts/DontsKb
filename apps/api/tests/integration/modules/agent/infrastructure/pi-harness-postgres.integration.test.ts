import { randomBytes, randomUUID } from 'node:crypto';
import type { ActorContext } from '@dontskb/shared';
import { type AssistantMessage, createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import type { KnowledgeTool } from '../../../../../src/modules/agent/application/agent-engine';
import { noopAgentObserver } from '../../../../../src/modules/agent/application/agent-observer';
import type { AgentRun } from '../../../../../src/modules/agent/domain/agent-state';
import { DrizzleAgentStore } from '../../../../../src/modules/agent/infrastructure/drizzle-agent-store';
import { PiAgentEngine } from '../../../../../src/modules/agent/infrastructure/pi-agent-engine';
import { PiPostgresStorageProvider } from '../../../../../src/modules/agent/infrastructure/pi-storage-provider';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

const provider = vi.hoisted(() => ({ stream: vi.fn() }));
vi.mock('@earendil-works/pi-ai/api/openai-responses', () => ({ streamSimple: provider.stream }));

const usage = {
  input: 10,
  output: 2,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 12,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};
function response(content: AssistantMessage['content'], stopReason: 'stop' | 'toolUse') {
  const message: AssistantMessage = {
    role: 'assistant',
    content,
    api: 'openai-responses',
    provider: 'dontskb',
    model: 'test',
    timestamp: Date.now(),
    stopReason,
    usage,
  };
  const stream = createAssistantMessageEventStream();
  stream.push({ type: 'start', partial: { ...message, content: [], stopReason: 'pending' } });
  stream.push({ type: 'done', reason: stopReason, message });
  stream.end(message);
  return stream;
}

const client = createDatabaseClient(requireIntegrationDatabaseUrl());
const store = new DrizzleAgentStore(client.db);
afterAll(() => client.close());
beforeEach(() => provider.stream.mockReset());

it('runs a real Harness tool turn on PostgreSQL and continues after reopening Durable storage', async () => {
  const actor = { userId: randomUUID(), workspaceId: randomUUID() } as ActorContext;
  await seedWorkspaceOwner(client.db, {
    userId: actor.userId,
    workspaceId: actor.workspaceId,
    userName: 'Harness',
    workspaceName: 'Harness',
    now: new Date(),
    member: true,
  });
  const conversationId = randomUUID();
  await store.create(actor, conversationId, 'Harness PostgreSQL');
  const addRun = async (): Promise<AgentRun> => {
    const id = randomUUID();
    const run: AgentRun = {
      id,
      taskId: id,
      conversationId,
      clientOperationId: randomUUID(),
      sessionId: randomUUID(),
      status: 'running',
      modelId: 'test',
      networkEnabled: false,
      traceId: randomBytes(16).toString('hex'),
      createdAt: new Date().toISOString(),
      leaseOwner: 'integration-owner',
      leaseExpiresAt: new Date(Date.now() + 60_000).toISOString(),
      fencingToken: 1,
      modelRequests: 0,
      toolCalls: 0,
    };
    await store.mutateControl(actor, conversationId, state => {
      state.runs.push(run);
    });
    return run;
  };
  const first = await addRun();
  const tool: KnowledgeTool = {
    name: 'read_fact',
    description: 'Read one fact',
    properties: {},
    required: [],
    replay: 'safe',
    execute: async () => ({ fact: 'durable' }),
  };
  provider.stream
    .mockImplementationOnce(() =>
      response([{ type: 'toolCall', id: 'call-1', name: 'read_fact', arguments: {} }], 'toolUse'),
    )
    .mockImplementationOnce(() => response([{ type: 'text', text: 'First durable answer' }], 'stop'))
    .mockImplementationOnce(() => response([{ type: 'text', text: 'Second answer' }], 'stop'));
  const engine = new PiAgentEngine(new PiPostgresStorageProvider(client.db));
  const execute = (run: AgentRun, prompt: string, tools: KnowledgeTool[]): Promise<void> =>
    engine.execute({
      model: {
        id: 'test',
        name: 'Test',
        baseUrl: 'https://example.test',
        supportsImages: false,
        supportsReasoning: false,
        contextWindow: 32000,
        maxOutputTokens: 1000,
      },
      getApiKey: async () => 'test',
      check: async () => {},
      reserveBudget: async () => {},
      taskContext: async () => ({ taskId: run.taskId }),
      prompt,
      tools,
      observer: noopAgentObserver,
      conversationId,
      runId: run.id,
      leaseOwner: run.leaseOwner,
      fencingToken: run.fencingToken,
      traceId: run.traceId,
      parentSpanId: randomBytes(8).toString('hex'),
      signal: new AbortController().signal,
      emit: async () => {},
    });
  await execute(first, 'Read first', [tool]);
  const second = await addRun();
  await execute(second, 'Continue', []);
  expect(provider.stream).toHaveBeenCalledTimes(3);
  const secondContext = JSON.stringify(provider.stream.mock.calls[2]![1].messages);
  expect(secondContext).toContain('First durable answer');
  expect(secondContext).toContain('durable');
});

it('settles an orphaned cancelled submission before admitting a new run after host loss', async () => {
  const actor = { userId: randomUUID(), workspaceId: randomUUID() } as ActorContext;
  await seedWorkspaceOwner(client.db, {
    userId: actor.userId,
    workspaceId: actor.workspaceId,
    userName: 'Cancel',
    workspaceName: 'Cancel',
    now: new Date(),
    member: true,
  });
  const conversationId = randomUUID();
  await store.create(actor, conversationId, 'Harness cancellation');
  const addRun = async (): Promise<AgentRun> => {
    const id = randomUUID();
    const run: AgentRun = {
      id,
      taskId: id,
      conversationId,
      clientOperationId: randomUUID(),
      sessionId: randomUUID(),
      status: 'running',
      modelId: 'test',
      networkEnabled: false,
      traceId: randomBytes(16).toString('hex'),
      createdAt: new Date().toISOString(),
      leaseOwner: 'replacement-owner',
      leaseExpiresAt: new Date(Date.now() + 60_000).toISOString(),
      fencingToken: 1,
      modelRequests: 0,
      toolCalls: 0,
    };
    await store.mutateControl(actor, conversationId, state => {
      state.runs.push(run);
    });
    return run;
  };
  const emitted: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const engine = new PiAgentEngine(new PiPostgresStorageProvider(client.db));
  const execute = (run: AgentRun, signal: AbortSignal) =>
    engine.execute({
      model: {
        id: 'test',
        name: 'Test',
        baseUrl: 'https://example.test',
        supportsImages: false,
        supportsReasoning: false,
        contextWindow: 32_000,
        maxOutputTokens: 1_000,
      },
      getApiKey: async () => 'test',
      check: async () => {},
      reserveBudget: async () => {},
      taskContext: async () => ({ taskId: run.taskId }),
      prompt: 'Continue safely',
      tools: [],
      observer: noopAgentObserver,
      conversationId,
      runId: run.id,
      leaseOwner: run.leaseOwner,
      fencingToken: run.fencingToken,
      traceId: run.traceId,
      parentSpanId: randomBytes(8).toString('hex'),
      signal,
      emit: async (type, payload) => {
        emitted.push({ type, payload });
      },
    });
  provider.stream.mockImplementationOnce((_model, _context, options) => {
    const hanging = createAssistantMessageEventStream();
    options.signal.addEventListener(
      'abort',
      () => {
        const message: AssistantMessage = {
          role: 'assistant',
          content: [],
          api: 'openai-responses',
          provider: 'dontskb',
          model: 'test',
          timestamp: Date.now(),
          stopReason: 'aborted',
          usage,
        };
        hanging.push({ type: 'error', reason: 'aborted', error: message });
        hanging.end(message);
      },
      { once: true },
    );
    return hanging;
  });
  const first = await addRun();
  const lostHost = new AbortController();
  const abandoned = execute(first, lostHost.signal);
  await vi.waitFor(() => expect(provider.stream).toHaveBeenCalledTimes(1));
  lostHost.abort('host');
  await expect(abandoned).rejects.toBeTruthy();
  await store.mutateControl(actor, conversationId, state => {
    state.runs.find(item => item.id === first.id)!.status = 'cancelled';
  });

  provider.stream.mockImplementationOnce(() =>
    response([{ type: 'text', text: 'Recovered after cancellation' }], 'stop'),
  );
  const replacement = await addRun();
  await execute(replacement, new AbortController().signal);
  expect(emitted).toContainEqual({ type: 'assistant_message', payload: { text: 'Recovered after cancellation' } });
});
