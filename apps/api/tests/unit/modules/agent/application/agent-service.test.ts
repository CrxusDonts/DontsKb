import { createHash, randomUUID } from 'node:crypto';
import type { ActorContext } from '@dontskb/shared';
import { describe, expect, it, vi } from 'vitest';
import { contextId } from '../../../../../src/modules/agent/application/agent-content-view';
import type { AgentEngine, KnowledgeTool } from '../../../../../src/modules/agent/application/agent-engine';
import { type AgentObserver, noopAgentObserver } from '../../../../../src/modules/agent/application/agent-observer';
import {
  type AgentPageOperations,
  PageTreeChangedError,
} from '../../../../../src/modules/agent/application/agent-page-operations';
import { AgentProposalService } from '../../../../../src/modules/agent/application/agent-proposal-service';
import { AgentService } from '../../../../../src/modules/agent/application/agent-service';
import type { AgentState } from '../../../../../src/modules/agent/domain/agent-state';
import { IdempotencyConflictError } from '../../../../../src/modules/knowledge/application/document-changes-errors';
import type { DocumentChangesService } from '../../../../../src/modules/knowledge/application/document-changes-service';
import type { DocumentService } from '../../../../../src/modules/knowledge/application/document-service';
import {
  DocumentNotFoundError,
  RevisionConflictError,
} from '../../../../../src/modules/knowledge/application/knowledge-errors';
import type { SearchService } from '../../../../../src/modules/search/application/search-service';
import type { SettingsService } from '../../../../../src/modules/settings/application/settings-service';
import { AgentMemoryStore } from '../../../../support/agent-memory-store';

const actor = { workspaceId: randomUUID(), userId: randomUUID() } as ActorContext;
class MemoryStore extends AgentMemoryStore {
  state: AgentState = {
    schemaVersion: 1,
    conversation: {
      id: randomUUID(),
      title: '新对话',
      archived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    messages: [],
    runs: [],
    proposals: [],
    tasks: [],
    artifacts: [],
    sequence: 0,
  };
  transactionDepth = 0;
  mutationCount = 0;
  failAtMutation = -1;
  authorized = true;
  revokedSessions = new Set<string>();
  async create() {
    return this.state.conversation;
  }
  async list() {
    return { items: [this.state.conversation], nextCursor: null };
  }
  async read() {
    return structuredClone(this.state);
  }
  async mutate<T>(
    _actor: ActorContext,
    _id: string,
    fn: (
      state: AgentState,
      emit: (type: string, runId: string | null, payload?: Record<string, unknown>) => void,
    ) => T | Promise<T>,
  ): Promise<T> {
    if (++this.mutationCount === this.failAtMutation) throw new Error('Aggregate commit unavailable');
    this.transactionDepth++;
    try {
      return await fn(this.state, () => {
        this.state.sequence++;
      });
    } finally {
      this.transactionDepth--;
    }
  }
  async events() {
    return [];
  }
  async remove() {}
  async authorize(_actor: ActorContext, sessionId: string) {
    return this.authorized && !this.revokedSessions.has(sessionId);
  }
  async findRun() {
    return this.state.conversation.id;
  }
  async findProposal() {
    return this.state.conversation.id;
  }
}
function fixture(observer: AgentObserver = noopAgentObserver, pageOperations?: AgentPageOperations) {
  const store = new MemoryStore();
  const change = vi.fn().mockResolvedValue({ document: { revision: 2 }, preview: false });
  const execute = vi.fn().mockResolvedValue(undefined);
  const config = {
    defaultModelId: 'test',
    connections: [
      {
        id: 'test',
        baseUrl: 'https://example.test',
        apiKey: 'test-key',
        enabled: true,
        models: [
          {
            id: 'test',
            name: 'Test',
            enabled: true,
            supportsImages: false,
            supportsReasoning: false,
            contextWindow: 32000,
            maxOutputTokens: 1000,
          },
        ],
      },
    ],
  };
  const settings = { getRuntime: async () => config } as unknown as SettingsService;
  const documents = { get: vi.fn(async () => ({ title: 'Source', revision: 1 })) };
  const changes = { change } as unknown as DocumentChangesService;
  const observerFor = async () => observer;
  const service = new AgentService(
    store,
    { execute } as AgentEngine,
    settings,
    documents as unknown as DocumentService,
    changes,
    {} as SearchService,
    new AgentProposalService(store, changes, observerFor, pageOperations),
    observerFor,
    { search: vi.fn(), extract: vi.fn() },
    undefined,
    pageOperations,
  );
  const runId = randomUUID();
  store.state.runs.push({
    id: runId,
    taskId: runId,
    conversationId: store.state.conversation.id,
    clientOperationId: randomUUID(),
    sessionId: randomUUID(),
    status: 'waiting_confirmation',
    modelId: 'test',
    modelBinding: {
      connectionId: 'test',
      baseUrl: config.connections[0]!.baseUrl,
      configurationHash: createHash('sha256')
        .update(JSON.stringify({ model: config.connections[0]!.models[0] }))
        .digest('hex'),
    },
    networkEnabled: false,
    traceId: 'a'.repeat(32),
    createdAt: new Date().toISOString(),
    leaseOwner: '',
    leaseExpiresAt: new Date().toISOString(),
    fencingToken: 1,
  });
  const proposal = {
    id: randomUUID(),
    runId,
    documentId: randomUUID(),
    baseRevision: 1,
    digest: 'b'.repeat(64),
    summary: 'Rename',
    request: { baseRevision: 1, idempotencyKey: randomUUID(), title: 'New', operations: [] },
    preview: {},
    status: 'pending' as AgentState['proposals'][number]['status'],
    expiresAt: new Date(Date.now() + 50000).toISOString(),
  };
  store.state.proposals.push(proposal);
  return { service, store, proposal, change, execute, settings, documents };
}
function asMoveProposal(proposal: AgentState['proposals'][number]) {
  proposal.action = 'move';
  proposal.request = {
    operationKey: randomUUID(),
    treeFingerprint: 'f'.repeat(64),
    pageRequest: {
      action: 'move',
      documentId: proposal.documentId,
      baseRevision: proposal.baseRevision,
      targetParentId: null,
      beforeDocumentId: null,
    },
  };
}
describe('Agent proposal authorization', () => {
  it('writes only after confirmation and replays the stored success', async () => {
    const f = fixture();
    expect(f.change).not.toHaveBeenCalled();
    await f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, true);
    await f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, true);
    expect(f.change).toHaveBeenCalledTimes(1);
    expect(f.store.state.proposals[0]?.status).toBe('applied');
  });
  it('rejects altered previews and revoked sessions without writing', async () => {
    const f = fixture();
    await expect(f.service.decide(actor, 'session', f.proposal.id, 'c'.repeat(64), true)).rejects.toThrow();
    f.store.authorized = false;
    await expect(f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, true)).rejects.toThrow();
    expect(f.change).not.toHaveBeenCalled();
  });
  it('a rejection never calls the writer and completes the waiting run', async () => {
    const f = fixture();
    await f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, false);
    expect(f.change).not.toHaveBeenCalled();
    expect(f.store.state.proposals[0]?.status).toBe('rejected');
    expect(f.store.state.runs[0]?.status).toBe('completed');
  });
  it('replays a rejected decision when the response was lost', async () => {
    const f = fixture();
    const operationId = randomUUID();

    const first = await f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, false, operationId);
    const replay = await f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, false, operationId);

    expect(replay).toEqual(first);
    expect(f.change).not.toHaveBeenCalled();
  });
  it('rejects reusing a decision operation ID with different input', async () => {
    const f = fixture();
    const operationId = randomUUID();

    await f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, false, operationId);

    await expect(
      f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, true, operationId),
    ).rejects.toThrow('Decision operation does not match');
  });
  it('marks revision conflicts without updating the frozen request', async () => {
    const f = fixture();
    const error = new RevisionConflictError(1, 2);
    f.change.mockRejectedValue(error);
    await f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, true);
    expect(f.store.state.proposals[0]?.status).toBe('conflict');
    expect(f.proposal.request.baseRevision).toBe(1);
  });
  it.each([new PageTreeChangedError(), new IdempotencyConflictError()])(
    'settles a page operation rejected before it wrote anything',
    async error => {
      const apply = vi.fn().mockRejectedValue(error);
      const f = fixture(noopAgentObserver, { apply } as unknown as AgentPageOperations);
      asMoveProposal(f.proposal);
      await f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, true);
      expect(apply).toHaveBeenCalledTimes(1);
      expect(f.change).not.toHaveBeenCalled();
      expect(f.store.state.proposals[0]?.status).toBe('conflict');
      expect(f.store.state.runs[0]?.errorCode).toBe('revision_conflict');
    },
  );
});

describe('Agent lifecycle recovery and public responses', () => {
  it('expires pending previews, releases confirmation wait, and accepts another request', async () => {
    const f = fixture();
    f.proposal.expiresAt = new Date(Date.now() - 1).toISOString();
    const snapshot = await f.service.snapshot(actor, f.store.state.conversation.id);
    expect(snapshot.proposals[0]?.status).toBe('expired');
    expect(snapshot.runs[0]?.status).toBe('completed');
    expect(f.change).not.toHaveBeenCalled();
    const run = await f.service.send(actor, 'session', f.store.state.conversation.id, {
      clientOperationId: randomUUID(),
      text: 'Next',
      contexts: [],
    });
    expect(run).not.toHaveProperty('sessionId');
    expect(run).not.toHaveProperty('leaseOwner');
    expect(run).not.toHaveProperty('leaseExpiresAt');
    expect(run).not.toHaveProperty('fencingToken');
    await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
  });
  it('interrupts an expired lease, skips revoked queued sessions, and dispatches the still-authorized request', async () => {
    const f = fixture();
    const original = f.store.state.runs[0]!;
    original.status = 'running';
    original.leaseExpiresAt = new Date(Date.now() - 1000).toISOString();
    const revoked = {
      ...original,
      id: randomUUID(),
      clientOperationId: randomUUID(),
      sessionId: 'revoked',
      status: 'queued' as const,
    };
    const queued = {
      ...original,
      id: randomUUID(),
      clientOperationId: randomUUID(),
      sessionId: 'valid',
      status: 'queued' as const,
    };
    f.store.revokedSessions.add('revoked');
    f.store.state.runs.push(revoked, queued);
    const requestMessageId = randomUUID();
    f.store.state.messages.push({
      id: requestMessageId,
      runId: queued.id,
      role: 'user',
      text: 'Queued question',
      contexts: [],
      createdAt: new Date().toISOString(),
    });
    queued.taskId = queued.id;
    f.store.state.tasks.push({
      id: queued.id,
      runId: queued.id,
      requestMessageId,
      goal: 'Queued question',
      goalRevision: 1,
      delivery: 'answer',
      structured: false,
      criteria: ['回答'],
      progress: [],
      status: 'active',
      modelRequests: 0,
      toolCalls: 0,
      repairCount: 0,
      createdAt: queued.createdAt,
      updatedAt: queued.createdAt,
    });
    await f.service.snapshot(actor, f.store.state.conversation.id);
    expect(original.status).toBe('interrupted');
    expect(f.proposal.status).toBe('expired');
    expect(revoked.status).toBe('cancelled');
    await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
    expect(f.execute.mock.calls[0]?.[0]).toMatchObject({ runId: queued.id });
    expect(f.execute.mock.calls[0]?.[0].prompt).toContain('Queued question');
    await vi.waitFor(() => expect(queued.status).toBe('completed'));
  });
  it('cancels confirmation waits after authorization is revoked, without a write', async () => {
    const f = fixture();
    f.store.revokedSessions.add(f.store.state.runs[0]!.sessionId);
    const snapshot = await f.service.snapshot(actor, f.store.state.conversation.id);
    expect(snapshot.runs[0]?.status).toBe('cancelled');
    expect(snapshot.proposals[0]?.status).toBe('expired');
    expect(f.change).not.toHaveBeenCalled();
  });
  it('redacts idempotent send, resume, and approval responses consistently with snapshots', async () => {
    const f = fixture();
    const original = f.store.state.runs[0]!;
    const replay = await f.service.send(actor, 'session', f.store.state.conversation.id, {
      clientOperationId: original.clientOperationId,
      text: 'Retry',
      contexts: [],
    });
    expect(replay).not.toHaveProperty('sessionId');
    expect(replay).not.toHaveProperty('fencingToken');
    const approved = await f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, true);
    expect(approved).not.toHaveProperty('request');
    expect(approved.status).toBe('applied');
    original.status = 'failed';
    const resumed = await f.service.resume(actor, 'session', original.id, randomUUID());
    expect(resumed).not.toHaveProperty('sessionId');
    expect(resumed).not.toHaveProperty('leaseOwner');
    expect(resumed.resumedFrom).toBe(original.id);
    await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
  });
  it("keeps a resumed turn in the user's own words and moves the guidance into the prompt", async () => {
    const f = fixture();
    const original = f.store.state.runs[0]!;
    f.store.state.messages.push({
      id: randomUUID(),
      runId: original.id,
      role: 'user',
      text: '整理这篇文章的结构',
      contexts: [],
      createdAt: new Date().toISOString(),
    });
    original.status = 'failed';
    const resumed = await f.service.resume(actor, 'session', original.id, randomUUID());
    await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
    // The transcript is what the user reads back, so it holds only what the user wrote.
    expect(f.store.state.messages.filter(message => message.role === 'user').map(message => message.text)).toEqual([
      '整理这篇文章的结构',
      '整理这篇文章的结构',
    ]);
    const prompt: string = f.execute.mock.calls[0]![0].prompt;
    expect(prompt.startsWith('整理这篇文章的结构\n\n')).toBe(true);
    expect(prompt).toContain('not execution receipts');
    expect(resumed.resumedFrom).toBe(original.id);
  });
  it('does not stack resume guidance when a resumed run is resumed again', async () => {
    const f = fixture();
    const original = f.store.state.runs[0]!;
    f.store.state.messages.push({
      id: randomUUID(),
      runId: original.id,
      role: 'user',
      text: 'Question',
      contexts: [],
      createdAt: new Date().toISOString(),
    });
    original.status = 'failed';
    const first = await f.service.resume(actor, 'session', original.id, randomUUID());
    await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(f.store.state.runs.find(run => run.id === first.id)?.status).toBe('completed'));
    f.store.state.runs.find(run => run.id === first.id)!.status = 'failed';
    await f.service.resume(actor, 'session', first.id, randomUUID());
    await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(2));
    const prompt: string = f.execute.mock.calls[1]![0].prompt;
    expect(prompt.match(/not execution receipts/g)).toHaveLength(1);
    expect(f.store.state.messages.filter(message => message.role === 'user').map(message => message.text)).toEqual([
      'Question',
      'Question',
      'Question',
    ]);
  });

  it('continues only the latest blocked Task run while preserving its goal and aggregate budget', async () => {
    const f = fixture();
    const original = f.store.state.runs[0]!;
    f.proposal.status = 'expired';
    original.status = 'completed';
    f.store.state.messages.push({
      id: randomUUID(),
      runId: original.id,
      role: 'user',
      text: '原始请求',
      contexts: [],
      createdAt: original.createdAt,
    });
    f.store.state.tasks.push({
      id: original.taskId,
      runId: original.id,
      requestMessageId: f.store.state.messages[0]!.id,
      goal: '原始完整目标',
      goalRevision: 3,
      delivery: 'answer',
      structured: true,
      criteria: ['完成'],
      progress: [],
      status: 'blocked',
      modelRequests: 19,
      toolCalls: 27,
      repairCount: 2,
      createdAt: original.createdAt,
      updatedAt: original.createdAt,
    });

    const resumed = await f.service.resume(actor, 'session', original.id, randomUUID());
    expect(resumed).toMatchObject({
      taskId: original.taskId,
      resumedFrom: original.id,
      modelRequests: 0,
      toolCalls: 0,
    });
    expect(f.store.state.tasks[0]).toMatchObject({
      goal: '原始完整目标',
      goalRevision: 3,
      modelRequests: 19,
      toolCalls: 27,
      repairCount: 0,
    });
    original.status = 'failed';
    await expect(f.service.resume(actor, 'session', original.id, randomUUID())).rejects.toThrow('Only ended runs');
    f.store.state.tasks[0]!.status = 'completed';
    f.store.state.runs.at(-1)!.status = 'failed';
    await expect(f.service.resume(actor, 'session', f.store.state.runs.at(-1)!.id, randomUUID())).rejects.toThrow(
      'Only ended runs',
    );
  });
});

describe('Agent intent transaction boundaries', () => {
  it('performs authorization and content writes after aggregate transactions are released', async () => {
    const f = fixture();
    const authorize = vi.spyOn(f.store, 'authorize').mockImplementation(async () => {
      expect(f.store.transactionDepth).toBe(0);
      return true;
    });
    f.change.mockImplementation(async () => {
      expect(f.store.transactionDepth).toBe(0);
      expect(f.proposal.status).toBe('executing');
      return { document: { revision: 2 }, preview: false };
    });
    await f.service.snapshot(actor, f.store.state.conversation.id);
    await f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, true);
    expect(authorize).toHaveBeenCalled();
    expect(f.change).toHaveBeenCalledTimes(1);
    expect(f.proposal.status).toBe('applied');
  });
  it('keeps an unknown outcome replayable with the same immutable key and prevents cancellation while reconciliation is pending', async () => {
    const f = fixture();
    const originalRequest = structuredClone(f.proposal.request);
    f.change
      .mockRejectedValueOnce(new Error('Response was lost'))
      .mockResolvedValueOnce({ document: { revision: 2 }, replayed: true });
    await expect(f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, true)).rejects.toThrow(
      'Response was lost',
    );
    expect(f.proposal.status).toBe('executing');
    expect(f.store.state.runs[0]?.status).toBe('waiting_confirmation');
    await expect(f.service.cancel(actor, f.proposal.runId)).rejects.toThrow('verify its result');
    const result = await f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, true);
    expect(result.status).toBe('applied');
    expect(result).not.toHaveProperty('request');
    expect(f.change.mock.calls[0]?.[2]).toEqual(originalRequest);
    expect(f.change.mock.calls[1]?.[2]).toEqual(originalRequest);
  });
});

it('never changes a successful-but-unrecorded write into a rejected or expired proposal', async () => {
  const f = fixture();
  f.store.failAtMutation = 2;
  await expect(f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, true)).rejects.toThrow(
    'Aggregate commit unavailable',
  );
  expect(f.change).toHaveBeenCalledTimes(1);
  expect(f.proposal.status).toBe('executing');
  f.proposal.expiresAt = new Date(Date.now() - 1000).toISOString();
  const snapshot = await f.service.snapshot(actor, f.store.state.conversation.id);
  expect(snapshot.proposals[0]?.status).toBe('executing');
  expect(snapshot.runs[0]?.status).toBe('waiting_confirmation');
  await expect(f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, false)).rejects.toThrow(
    'reconciled',
  );
  const recovered = await f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, true);
  expect(recovered.status).toBe('applied');
  expect(f.change.mock.calls[0]?.[2]).toEqual(f.change.mock.calls[1]?.[2]);
});

it('ends a first approval whose target was deleted, but does not reinterpret a missing target after an unknown write', async () => {
  const fresh = fixture();
  fresh.change.mockRejectedValue(new DocumentNotFoundError(fresh.proposal.documentId));
  const result = await fresh.service.decide(actor, 'session', fresh.proposal.id, fresh.proposal.digest, true);
  expect(result.status).toBe('conflict');
  expect(fresh.store.state.runs[0]?.status).toBe('completed');
  const replay = fixture();
  replay.change
    .mockRejectedValueOnce(new Error('Unknown commit outcome'))
    .mockRejectedValueOnce(new DocumentNotFoundError(replay.proposal.documentId));
  await expect(
    replay.service.decide(actor, 'session', replay.proposal.id, replay.proposal.digest, true),
  ).rejects.toThrow('Unknown commit');
  await expect(
    replay.service.decide(actor, 'session', replay.proposal.id, replay.proposal.digest, true),
  ).rejects.toThrow('not found');
  expect(replay.proposal.status).toBe('executing');
  expect(replay.store.state.runs[0]?.status).toBe('waiting_confirmation');
});

it('provides confirmed application receipts to a later model turn without exposing pending requests', async () => {
  const f = fixture();
  await f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, true);
  let outcome: unknown;
  f.execute.mockImplementation(async (input: Parameters<AgentEngine['execute']>[0]) => {
    outcome = await input.tools.find(tool => tool.name === 'read_change_receipts')!.execute({});
  });
  await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: 'Was it applied?',
    contexts: [],
  });
  await vi.waitFor(() =>
    expect(outcome).toMatchObject({
      items: [{ proposalId: f.proposal.id, status: 'applied', receipt: { resultingRevision: 2 } }],
    }),
  );
  expect(JSON.stringify(outcome)).not.toContain('idempotencyKey');
});

it('does not pass legacy checkpoints into the Harness engine', async () => {
  const f = fixture();
  const completed = f.store.state.runs[0]!;
  completed.status = 'completed';
  f.proposal.status = 'expired';
  f.store.state.runs.push({ ...completed, id: randomUUID(), status: 'failed' });
  await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: 'Continue',
    contexts: [],
  });
  await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
  expect(f.execute.mock.calls[0]?.[0]).not.toHaveProperty('history');
});

it('rejects changed model endpoints for queued requests without sending their frozen context', async () => {
  const f = fixture();
  const first = f.store.state.runs[0]!;
  first.status = 'running';
  first.leaseExpiresAt = new Date(Date.now() + 30000).toISOString();
  f.proposal.status = 'expired';
  const runtime = f.settings;
  const config = await runtime.getRuntime(actor.workspaceId);
  vi.spyOn(runtime, 'getRuntime').mockImplementation(async () => config);
  const queued = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: 'Private context',
    contexts: [],
  });
  expect(queued.status).toBe('queued');
  expect(queued).not.toHaveProperty('modelBinding');
  config.connections[0]!.baseUrl = 'https://different.example.test';
  first.status = 'completed';
  await f.service.snapshot(actor, f.store.state.conversation.id);
  await vi.waitFor(() => expect(f.store.state.runs.at(-1)?.status).toBe('failed'));
  expect(f.execute).not.toHaveBeenCalled();
  expect(f.store.state.runs.at(-1)?.errorCode).toBe('model_configuration_changed');
});

it('does not execute legacy queued requests without a frozen connection binding', async () => {
  const f = fixture();
  const run = f.store.state.runs[0]!;
  run.status = 'queued';
  delete run.modelBinding;
  f.proposal.status = 'expired';
  await f.service.snapshot(actor, f.store.state.conversation.id);
  await vi.waitFor(() => expect(run.status).toBe('failed'));
  expect(run.errorCode).toBe('model_configuration_changed');
  expect(f.execute).not.toHaveBeenCalled();
});

it('allows credential rotation at the bound endpoint without exposing the model binding', async () => {
  const f = fixture();
  f.store.state.runs[0]!.status = 'completed';
  f.proposal.status = 'expired';
  const config = await f.settings.getRuntime(actor.workspaceId);
  vi.spyOn(f.settings, 'getRuntime').mockImplementation(async () => config);
  let key: string | undefined;
  f.execute.mockImplementation(async (input: Parameters<AgentEngine['execute']>[0]) => {
    config.connections[0]!.apiKey = 'rotated-test-key';
    key = await input.getApiKey();
  });
  const run = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: 'Next',
    contexts: [],
  });
  await vi.waitFor(() => expect(f.store.state.runs.at(-1)?.status).toBe('completed'));
  expect(key).toBe('rotated-test-key');
  expect(run).not.toHaveProperty('modelBinding');
  expect((await f.service.snapshot(actor, f.store.state.conversation.id)).runs.at(-1)).not.toHaveProperty(
    'modelBinding',
  );
});

it('accepts a persisted binding after JSONB changes object key order', async () => {
  const f = fixture();
  const first = f.store.state.runs[0]!;
  first.status = 'running';
  first.leaseExpiresAt = new Date(Date.now() + 30000).toISOString();
  f.proposal.status = 'expired';
  await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: 'Queued',
    contexts: [],
  });
  const queued = f.store.state.runs.at(-1)!;
  const binding = queued.modelBinding!;
  queued.modelBinding = {
    baseUrl: binding.baseUrl,
    configurationHash: binding.configurationHash,
    connectionId: binding.connectionId,
  };
  first.status = 'completed';
  await f.service.snapshot(actor, f.store.state.conversation.id);
  await vi.waitFor(() => expect(queued.status).toBe('completed'));
  expect(f.execute).toHaveBeenCalledTimes(1);
});

it('runs Harness streaming callbacks through dedicated store commands without legacy checkpoint I/O', async () => {
  const f = fixture();
  f.store.state.runs[0]!.status = 'completed';
  f.proposal.status = 'expired';
  const commands = {
    renewLease: vi.fn(async () => {}),
    emitRunEvent: vi.fn(async () => {}),
  };
  Object.assign(f.store, commands);
  f.execute.mockImplementation(async (input: Parameters<AgentEngine['execute']>[0]) => {
    const before = f.store.mutationCount;
    await input.check();
    await input.emit('assistant_message', { text: 'Answer' });
    expect(f.store.mutationCount).toBe(before);
  });
  const run = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: 'Continue',
    contexts: [],
  });
  await vi.waitFor(() => expect(f.store.state.runs.at(-1)?.status).toBe('completed'));
  expect(f.execute.mock.calls[0]?.[0]).not.toHaveProperty('history');
  expect(commands.renewLease).toHaveBeenCalledTimes(2);
  expect(commands.emitRunEvent).toHaveBeenCalledWith(
    actor,
    f.store.state.conversation.id,
    expect.objectContaining({ id: run.id }),
    'assistant_message',
    { text: 'Answer' },
  );
});

it('persists assistant messages and merges model steps without double-counting usage', async () => {
  const f = fixture();
  f.store.state.runs[0]!.status = 'completed';
  f.proposal.status = 'expired';
  f.execute.mockImplementation(async (input: Parameters<AgentEngine['execute']>[0]) => {
    await input.emit('model_status', { spanId: 'first', status: 'running' });
    await input.emit('model_status', {
      spanId: 'first',
      status: 'completed',
      usage: { inputTokens: 2, outputTokens: 3, totalTokens: 5 },
    });
    await input.emit('model_status', {
      spanId: 'second',
      status: 'completed',
      usage: { inputTokens: 7, outputTokens: 11, totalTokens: 18, cacheReadTokens: 5, cacheWriteTokens: 1 },
    });
    await input.emit('tool_status', { spanId: 'tool', status: 'completed' });
    await input.emit('assistant_message', { text: 'Saved answer' });
  });
  await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: 'Continue',
    contexts: [],
  });
  await vi.waitFor(() => expect(f.store.state.runs.at(-1)?.status).toBe('completed'));
  expect(f.store.state.runs.at(-1)?.timeline).toHaveLength(3);
  expect(f.store.state.runs.at(-1)?.usage).toEqual({
    inputTokens: 9,
    outputTokens: 14,
    totalTokens: 23,
    cacheReadTokens: 5,
    cacheWriteTokens: 1,
  });
  expect(f.store.state.messages.at(-1)).toMatchObject({ role: 'assistant', text: 'Saved answer', contexts: [] });
});

it.each(['owner', 'fence', 'expired', 'ended'] as const)(
  'rejects stale %s writes through every memory command',
  async reason => {
    const f = fixture();
    const run = f.store.state.runs[0]!;
    run.status = 'running';
    run.leaseOwner = 'worker';
    run.leaseExpiresAt = new Date(Date.now() + 30_000).toISOString();
    const claimed = structuredClone(run);
    if (reason === 'owner') run.leaseOwner = 'other';
    if (reason === 'fence') run.fencingToken++;
    if (reason === 'expired') run.leaseExpiresAt = new Date(Date.now() - 1).toISOString();
    if (reason === 'ended') run.status = 'cancelled';
    const before = structuredClone(f.store.state);
    await expect(f.store.renewLease(actor, run.conversationId, claimed)).rejects.toThrow('lease');
    await expect(
      f.store.emitRunEvent(actor, run.conversationId, claimed, 'assistant_message', { text: 'Stale' }),
    ).rejects.toThrow('lease');
    expect(f.store.state).toEqual(before);
  },
);

describe('Agent message pages and automatic web availability', () => {
  it('returns the latest 30 messages and pages older rows without changing execution history', async () => {
    const f = fixture();
    f.proposal.status = 'rejected';
    f.store.state.runs[0]!.status = 'completed';
    f.store.state.messages = Array.from({ length: 65 }, (_, i) => ({
      id: randomUUID(),
      runId: f.proposal.runId,
      role: 'user' as const,
      text: String(i),
      contexts: [],
      createdAt: new Date().toISOString(),
    }));
    const snapshot = await f.service.snapshot(actor, f.store.state.conversation.id);
    expect(snapshot.messages.map(m => m.text)).toEqual(Array.from({ length: 30 }, (_, i) => String(i + 35)));
    const page = await f.store.readMessagePage(actor, f.store.state.conversation.id, snapshot.nextMessageCursor!);
    expect(page.items.map(m => m.text)).toEqual(Array.from({ length: 30 }, (_, i) => String(i + 5)));
    expect((await f.store.readMessagePage(actor, f.store.state.conversation.id, page.nextCursor!)).items).toHaveLength(
      5,
    );
    expect((await f.store.read()).messages).toHaveLength(65);
    await expect(f.store.readMessagePage(actor, f.store.state.conversation.id, randomUUID())).rejects.toThrow('cursor');
  });
  it.each([
    { enabled: true, apiKey: 'test-key', expected: true },
    { enabled: false, apiKey: 'test-key', expected: false },
    { enabled: true, apiKey: undefined, expected: false },
  ])(
    'freezes network availability from enabled settings and credentials: %j',
    async ({ enabled, apiKey, expected }) => {
      const f = fixture();
      f.proposal.status = 'rejected';
      const previous = f.store.state.runs[0]!;
      previous.status = 'completed';
      const config = await f.settings.getRuntime(actor.workspaceId);
      config.tavily = { ...config.tavily, enabled, ...(apiKey ? { apiKey } : {}) };
      const run = await f.service.send(actor, 'session', f.store.state.conversation.id, {
        clientOperationId: randomUUID(),
        text: 'Recent facts',
        contexts: [],
      });
      expect(run.networkEnabled).toBe(expected);
      await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
      await vi.waitFor(() => expect(f.store.state.runs.at(-1)?.status).toBe('completed'));
      const toolNames = f.execute.mock.calls[0]![0].tools.map((tool: { name: string }) => tool.name);
      expect(toolNames.includes('web_search')).toBe(expected);
      expect(toolNames.includes('read_web_page')).toBe(expected);
      config.tavily.enabled = false;
      f.store.state.runs.at(-1)!.status = 'failed';
      const resumed = await f.service.resume(actor, 'session', run.id, randomUUID());
      expect(resumed.networkEnabled).toBe(false);
      await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(2));
    },
  );
});

it('approval has its own trace linked to the originating execution', async () => {
  const begin = vi.fn(noopAgentObserver.begin);
  const f = fixture({ begin, shutdown: async () => {} });
  await f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, true);
  const approval = begin.mock.calls.find(([input]) => input.kind === 'application')![0];
  expect(approval.traceId).not.toBe(f.store.state.runs[0]!.traceId);
  expect(approval.relatedTraceId).toBe(f.store.state.runs[0]!.traceId);
  expect(approval.sessionId).toBe(f.store.state.conversation.id);
});

it('reads frozen context through the simple tool without depending on live document reads', async () => {
  const f = fixture();
  f.store.state.runs[0]!.status = 'completed';
  f.proposal.status = 'expired';
  const context = {
    kind: 'selection' as const,
    title: 'Source',
    documentId: randomUUID(),
    text: '冻结选区',
    baseRevision: 1,
  };
  f.execute.mockImplementation(async (input: Parameters<AgentEngine['execute']>[0]) => {
    expect(input.prompt).toContain('冻结选区');
    const tool = input.tools.find(tool => tool.name === 'read_attached_context')!;
    const result = await tool.execute({ contextId: contextId(context) });
    expect(result).toMatchObject({
      source: 'attached',
      documentId: context.documentId,
      text: '冻结选区',
      nextCursor: null,
    });
    await expect(tool.execute({ contextId: 'unknown' })).rejects.toThrow('not_found');
  });
  await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: 'Read selection',
    contexts: [context],
  });
  await vi.waitFor(() => expect(f.store.state.runs.at(-1)?.status).toBe('completed'));
  expect(f.execute).toHaveBeenCalledTimes(1);
});

describe('explicit proposal refinement', () => {
  const content = {
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { blockId: 'paragraph' }, content: [{ type: 'text', text: '建议内容' }] }],
  };
  it('freezes the selected proposal, preserves its payload, and never writes before confirmation', async () => {
    const f = fixture();
    f.proposal.preview = { document: { title: 'New', content } };
    const original = structuredClone(f.proposal);
    const operation = randomUUID();
    const run = await f.service.send(actor, 'session', f.store.state.conversation.id, {
      clientOperationId: operation,
      text: '保留原来第二段',
      mode: 'edit',
      editTargetDocumentId: f.proposal.documentId,
      contexts: [],
      refineProposalId: f.proposal.id,
    });
    await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
    expect(f.change).not.toHaveBeenCalled();
    expect(f.proposal.request).toEqual(original.request);
    expect(f.proposal.preview).toEqual(original.preview);
    expect(f.proposal.status).toBe('rejected');
    const message = f.store.state.messages.find(item => item.runId === run.id)!;
    expect(message.contexts[0]).toMatchObject({ proposalId: f.proposal.id, baseRevision: 1 });
    expect(f.execute.mock.calls[0]![0].prompt).toContain(f.proposal.id);
    expect(run.interaction).toBeUndefined();
    const again = await f.service.send(actor, 'session', f.store.state.conversation.id, {
      clientOperationId: operation,
      text: '保留原来第二段',
      mode: 'edit',
      editTargetDocumentId: f.proposal.documentId,
      contexts: [],
      refineProposalId: f.proposal.id,
    });
    expect(again.id).toBe(run.id);
    expect(f.store.state.messages.filter(item => item.runId === run.id)).toHaveLength(1);
  });
  it('rejects missing, executing and stale source proposals without discarding them', async () => {
    const f = fixture();
    f.proposal.preview = { document: { title: 'New', content } };
    const send = (id = f.proposal.id) =>
      f.service.send(actor, 'session', f.store.state.conversation.id, {
        clientOperationId: randomUUID(),
        text: '继续调整',
        contexts: [],
        refineProposalId: id,
      });
    await expect(send(randomUUID())).rejects.toThrow('not in this conversation');
    f.proposal.status = 'executing';
    await expect(send()).rejects.toThrow('cannot be refined');
    f.proposal.status = 'pending';
    f.documents.get.mockResolvedValue({ title: 'Source', revision: 2 });
    await expect(send()).rejects.toThrow('Article changed');
    expect(f.proposal.status).toBe('pending');
    expect(f.change).not.toHaveBeenCalled();
  });
});

it('continues a long proposal through a frozen reference and paginated reads without duplicating its body', async () => {
  const f = fixture();
  const content = {
    type: 'doc',
    content: [
      { type: 'paragraph', attrs: { blockId: 'long' }, content: [{ type: 'text', text: '长文'.repeat(80000) }] },
    ],
  };
  f.proposal.preview = { document: { title: '长文章', content } };
  f.execute.mockImplementation(async (input: Parameters<AgentEngine['execute']>[0]) => {
    expect(input.prompt.length).toBeLessThan(3000);
    const read = input.tools.find(tool => tool.name === 'read_proposal')!;
    const result = (await read.execute({ proposalId: f.proposal.id })) as { text: string; nextCursor: string };
    expect(result.text.length).toBeLessThanOrEqual(12000);
    expect(result.nextCursor).toBeTruthy();
    const attached = input.tools.find(tool => tool.name === 'read_attached_context')!;
    const context = f.store.state.messages.at(-1)!.contexts[0]!;
    await expect(attached.execute({ contextId: contextId(context) })).resolves.toMatchObject({
      proposalId: f.proposal.id,
      text: result.text,
    });
  });
  await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: '标题更简短',
    contexts: [],
    refineProposalId: f.proposal.id,
  });
  await vi.waitFor(() => expect(f.store.state.runs.at(-1)?.status).toBe('completed'));
  expect(f.execute).toHaveBeenCalledTimes(1);
  expect(f.store.state.messages.at(-1)!.contexts[0]).not.toHaveProperty('content');
  expect(f.change).not.toHaveBeenCalled();
});

it('records root success only after the final transaction commits', async () => {
  const endings: Array<{ kind: string; status: string }> = [];
  const f = fixture({
    begin: input => ({
      traceId: input.traceId,
      spanId: input.spanId ?? 'a'.repeat(16),
      end: result => {
        endings.push({ kind: input.kind, status: result.status });
      },
    }),
    shutdown: async () => {},
  });
  f.store.state.runs[0]!.status = 'completed';
  f.proposal.status = 'expired';
  const mutate = f.store.mutateControl.bind(f.store);
  f.execute.mockImplementation(async () => {
    vi.spyOn(f.store, 'mutateControl').mockImplementationOnce(async (actor, id, operation) =>
      mutate(actor, id, async (state, emit) => {
        const run = state.runs.at(-1)!;
        const before = run.status;
        await operation(state, emit);
        expect(endings).not.toContainEqual({ kind: 'run', status: 'success' });
        run.status = before;
        throw new Error('Commit failed');
      }),
    );
  });
  await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: 'Read',
    contexts: [],
  });
  await vi.waitFor(() => expect(f.store.state.runs.at(-1)?.errorCode).toBe('persistence_failed'));
  expect(endings).toContainEqual({ kind: 'run', status: 'failed' });
  expect(endings).not.toContainEqual({ kind: 'run', status: 'success' });
});

it('derives the run outcome from its own steps instead of assuming completion', async () => {
  const outcomes: Array<{ status: string; outcome?: string }> = [];
  const observe = () => {
    const f = fixture({
      begin: input => ({
        traceId: input.traceId,
        spanId: input.spanId ?? 'a'.repeat(16),
        end: result => {
          if (input.kind === 'run')
            outcomes.push({ status: result.status, ...(result.outcome ? { outcome: result.outcome } : {}) });
        },
      }),
      shutdown: async () => {},
    });
    // send refuses a new message while a proposal awaits confirmation, so start from a settled run.
    f.store.state.runs[0]!.status = 'completed';
    f.proposal.status = 'expired';
    return f;
  };
  const ask = async (f: ReturnType<typeof observe>, text: string) => {
    await f.service.send(actor, 'session', f.store.state.conversation.id, {
      clientOperationId: randomUUID(),
      text,
      contexts: [],
    });
  };
  const answered = observe();
  answered.execute.mockImplementation(async (input: Parameters<AgentEngine['execute']>[0]) => {
    await input.emit('tool_status', { name: 'read_document', status: 'completed' });
  });
  await ask(answered, 'Read');
  await vi.waitFor(() => expect(outcomes.at(-1)).toEqual({ status: 'success', outcome: 'answered' }));
  const partial = observe();
  partial.execute.mockImplementation(async (input: Parameters<AgentEngine['execute']>[0]) => {
    await input.emit('tool_status', { name: 'read_document', status: 'completed' });
    await input.emit('tool_status', { name: 'prepare_change', status: 'failed', errorCode: 'content_invalid' });
  });
  await ask(partial, 'Write');
  await vi.waitFor(() => expect(outcomes.at(-1)).toEqual({ status: 'success', outcome: 'answered_with_failed_steps' }));
  const waiting = observe();
  waiting.execute.mockImplementation(async (input: Parameters<AgentEngine['execute']>[0]) => {
    waiting.store.state.proposals.push({
      ...waiting.store.state.proposals[0]!,
      id: randomUUID(),
      runId: input.runId,
      status: 'pending',
    });
  });
  await ask(waiting, 'Refine');
  await vi.waitFor(() => expect(outcomes.at(-1)).toEqual({ status: 'waiting', outcome: 'waiting_confirmation' }));
  expect(outcomes).toHaveLength(3);
});

it('replays the same boundary feedback without consuming another durable repair attempt', async () => {
  const f = fixture();
  f.store.state.runs[0]!.status = 'completed';
  f.proposal.status = 'expired';
  const feedback: Array<string | undefined> = [];
  f.execute.mockImplementation(async (input: Parameters<AgentEngine['execute']>[0]) => {
    const task = f.store.state.tasks.find(item => item.id === input.runId)!;
    task.structured = true;
    task.progress = [{ id: 'work', label: 'Work', status: 'in_progress' }];
    task.repairCount = 1;
    task.result = {
      goalRevision: task.goalRevision,
      summary: 'Incomplete',
      satisfiedCriteria: [],
      unmetCriteria: [...task.criteria],
      proposalIds: [],
    };
    const boundary = [{ role: 'assistant', content: [{ type: 'text', text: 'Draft' }] }];
    feedback.push(await input.checkResult!(boundary));
    feedback.push(await input.checkResult!(boundary));
  });
  await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: 'Complete this',
    contexts: [],
  });
  await vi.waitFor(() => expect(feedback).toHaveLength(2));
  expect(feedback[1]).toBe(feedback[0]);
  expect(f.store.state.tasks.at(-1)?.repairCount).toBe(2);
});

it('lets the active worker settle a user cancellation before starting another run', async () => {
  const f = fixture();
  f.store.state.runs[0]!.status = 'completed';
  f.proposal.status = 'expired';
  f.execute.mockImplementation(
    input =>
      new Promise((_resolve, reject) => {
        input.signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
      }),
  );
  const run = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: 'Long task',
    contexts: [],
  });
  await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
  const snapshot = await f.service.cancel(actor, run.id);
  expect(snapshot.runs.find(item => item.id === run.id)?.status).toBe('cancelled');
  expect(snapshot.tasks.find(item => item.id === run.taskId)?.status).toBe('cancelled');
});

it('awaits interrupted persistence during shutdown and never launches queued work', async () => {
  const f = fixture();
  f.store.state.runs[0]!.status = 'completed';
  f.proposal.status = 'expired';
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  f.execute.mockImplementation(async (input: Parameters<AgentEngine['execute']>[0]) => {
    await new Promise<void>(resolve => input.signal.addEventListener('abort', () => resolve(), { once: true }));
    await gate;
    throw new Error('interrupted');
  });
  const id = f.store.state.conversation.id;
  const run = await f.service.send(actor, 'session', id, {
    clientOperationId: randomUUID(),
    text: 'Long task',
    contexts: [],
  });
  await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
  const queued = await f.service.send(actor, 'session', id, {
    clientOperationId: randomUUID(),
    text: 'Queued task',
    contexts: [],
  });
  let settled = false;
  const stopping = Promise.resolve(f.service.onApplicationShutdown()).then(() => {
    settled = true;
  });
  await new Promise(resolve => setImmediate(resolve));
  expect(settled).toBe(false);
  release();
  await stopping;
  expect(f.store.state.runs.find(item => item.id === run.id)).toMatchObject({
    status: 'interrupted',
    errorCode: 'worker_interrupted',
  });
  expect(f.store.state.runs.find(item => item.id === queued.id)?.status).toBe('queued');
  expect(f.execute).toHaveBeenCalledTimes(1);
  await expect(
    f.service.send(actor, 'session', id, {
      clientOperationId: randomUUID(),
      text: 'After shutdown',
      contexts: [],
    }),
  ).rejects.toThrow('stopping');
});

it('interrupts a run admitted before shutdown if its transaction commits after the stopping fence', async () => {
  const f = fixture();
  f.store.state.runs[0]!.status = 'completed';
  f.proposal.status = 'expired';
  const original = f.store.mutate.bind(f.store);
  let admitted!: () => void;
  const entered = new Promise<void>(resolve => {
    admitted = resolve;
  });
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  vi.spyOn(f.store, 'mutate').mockImplementation(async (actor, id, operation) => {
    const before = f.store.state.runs.length;
    const result = await original(actor, id, operation);
    if (f.store.state.runs.length > before) {
      admitted();
      await gate;
    }
    return result;
  });
  const sending = f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: 'Racing admission',
    contexts: [],
  });
  await entered;
  let settled = false;
  const stopping = f.service.onModuleDestroy().then(() => {
    settled = true;
  });
  await new Promise(resolve => setImmediate(resolve));
  expect(settled).toBe(false);
  release();
  await Promise.all([sending, stopping]);
  expect(f.execute).not.toHaveBeenCalled();
  expect(f.store.state.runs.at(-1)).toMatchObject({ status: 'interrupted', errorCode: 'worker_interrupted' });
  expect(f.store.state.tasks.at(-1)?.status).toBe('blocked');
});

it('bounds shutdown waiting when a provider ignores cancellation', async () => {
  const f = fixture();
  f.store.state.runs[0]!.status = 'completed';
  f.proposal.status = 'expired';
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  f.execute.mockImplementation(() => gate);
  const run = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: 'Uncooperative provider',
    contexts: [],
  });
  await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
  vi.useFakeTimers();
  try {
    let settled = false;
    const stopping = f.service.onModuleDestroy().then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await stopping;
    release();
    await vi.waitFor(() => expect(f.store.state.runs.find(item => item.id === run.id)?.status).toBe('interrupted'));
    expect(f.execute).toHaveBeenCalledTimes(1);
  } finally {
    release();
    vi.useRealTimers();
  }
});

it('drains an admitted proposal decision through the document write and applied receipt before shutdown completes', async () => {
  const f = fixture();
  let releaseWrite!: () => void;
  const writeGate = new Promise<void>(resolve => {
    releaseWrite = resolve;
  });
  let releaseReceipt!: () => void;
  const receiptGate = new Promise<void>(resolve => {
    releaseReceipt = resolve;
  });
  let receiptEntered = false;
  f.change.mockImplementation(async () => {
    await writeGate;
    return { document: { revision: 2 }, preview: false };
  });
  const original = f.store.mutate.bind(f.store);
  vi.spyOn(f.store, 'mutate').mockImplementation(async (actor, id, operation) => {
    const result = await original(actor, id, operation);
    if (f.proposal.status === 'applied') {
      receiptEntered = true;
      await receiptGate;
    }
    return result;
  });
  const deciding = f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, true, randomUUID());
  await vi.waitFor(() => expect(f.change).toHaveBeenCalledOnce());
  expect(f.proposal.status).toBe('executing');
  let settled = false;
  const stopping = f.service.onModuleDestroy().then(() => {
    settled = true;
  });
  try {
    await new Promise(resolve => setImmediate(resolve));
    expect(settled).toBe(false);
    releaseWrite();
    await vi.waitFor(() => expect(receiptEntered).toBe(true));
    expect(settled).toBe(false);
    releaseReceipt();
    const [result] = await Promise.all([deciding, stopping]);
    expect(result).toMatchObject({ status: 'applied', receipt: { document: { revision: 2 } } });
    expect(f.store.state.runs[0]?.status).toBe('completed');
    expect(f.execute).not.toHaveBeenCalled();
  } finally {
    releaseWrite();
    releaseReceipt();
    await Promise.allSettled([deciding, stopping]);
  }
});

it('rejects proposal decisions after the shutdown fence without persisting intent or writing content', async () => {
  const f = fixture();
  await f.service.onModuleDestroy();
  const mutationCount = f.store.mutationCount;
  await expect(
    f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, true, randomUUID()),
  ).rejects.toThrow('stopping');
  expect(f.proposal.status).toBe('pending');
  expect(f.store.mutationCount).toBe(mutationCount);
  expect(f.change).not.toHaveBeenCalled();
});

describe('capture enrichment tool boundary', () => {
  it('limits background runs and their resumes to attached materials and task artifacts', async () => {
    const f = fixture();
    f.store.state.runs = [];
    f.store.state.proposals = [];
    f.documents.get.mockRejectedValue(new Error('An external capture has no documentId'));
    const send = {
      clientOperationId: randomUUID(),
      text: '摘要材料',
      contexts: [{ kind: 'draft' as const, text: '原文' }],
    };
    const run = await f.service.sendCaptureEnrichment(actor, randomUUID(), f.store.state.conversation.id, send);
    await vi.waitFor(() => expect(f.execute).toHaveBeenCalled());
    const names = f.execute.mock.calls[0]![0].tools.map((tool: { name: string }) => tool.name);
    expect(f.documents.get).not.toHaveBeenCalled();
    expect(names).toContain('read_attached_context');
    expect(names).toContain('save_task_artifact');
    expect(names).not.toContain('prepare_document_change');
    expect(names).not.toContain('search_knowledge');
    expect(names).not.toContain('web_search');
    expect(names).not.toContain('read_web_page');
    await vi.waitFor(() => expect(f.store.state.runs.find(r => r.id === run.id)?.status).toBe('completed'));
    const previous = f.store.state.runs.find(r => r.id === run.id)!;
    previous.status = 'interrupted';
    f.store.state.tasks.find(t => t.id === run.taskId)!.status = 'blocked';
    await f.service.resume(actor, randomUUID(), run.id, randomUUID());
    await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(2));
    expect(f.execute.mock.calls[1]![0].tools.map((tool: { name: string }) => tool.name)).toEqual(names);
    await f.service.onModuleDestroy();
  });
});

it.each(['lease', 'revoked', 'queued_revoked'] as const)(
  'recovers %s and its Task atomically without a proposal',
  async reason => {
    const f = fixture();
    const run = f.store.state.runs[0]!;
    f.store.state.proposals = [];
    run.status = reason === 'queued_revoked' ? 'queued' : 'running';
    run.leaseExpiresAt = new Date(Date.now() + (reason === 'lease' ? -1000 : 60000)).toISOString();
    if (reason !== 'lease') f.store.revokedSessions.add(run.sessionId);
    if (reason === 'queued_revoked')
      f.store.state.runs.push({
        ...run,
        id: randomUUID(),
        taskId: randomUUID(),
        sessionId: 'other',
        status: 'running',
      });
    f.store.state.tasks.push({
      id: run.taskId,
      runId: run.id,
      requestMessageId: randomUUID(),
      goal: 'Answer',
      goalRevision: 1,
      delivery: 'answer',
      structured: false,
      criteria: ['answer'],
      progress: [],
      status: 'active',
      modelRequests: 0,
      toolCalls: 0,
      repairCount: 0,
      createdAt: run.createdAt,
      updatedAt: run.createdAt,
    });
    await f.service.snapshot(actor, f.store.state.conversation.id);
    expect(run.status).toBe(reason === 'lease' ? 'interrupted' : 'cancelled');
    expect(f.store.state.tasks[0]!.status).toBe(reason === 'lease' ? 'blocked' : 'cancelled');
  },
);

it('cancels Run and Task when authorization is revoked during execution', async () => {
  const f = fixture();
  f.store.state.runs[0]!.status = 'completed';
  f.store.state.proposals = [];
  f.execute.mockImplementation(async (input: Parameters<AgentEngine['execute']>[0]) => {
    f.store.revokedSessions.add('session');
    await input.check();
  });
  const run = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: 'Answer',
    contexts: [],
  });
  await vi.waitFor(() => expect(f.store.state.runs.find(item => item.id === run.id)!.status).toBe('cancelled'));
  expect(f.store.state.tasks.find(item => item.id === run.taskId)!.status).toBe('cancelled');
});

it.each(['cancelled', 'interrupted', 'failed', 'completed', 'applied'] as const)(
  'keeps the resumed Run authoritative through %s',
  async outcome => {
    const f = fixture();
    f.store.state.runs[0]!.status = 'completed';
    f.store.state.proposals = [];
    f.execute.mockRejectedValueOnce(new Error('first run failed'));
    const first = await f.service.send(actor, 'session', f.store.state.conversation.id, {
      clientOperationId: randomUUID(),
      text: 'Answer',
      contexts: [],
    });
    await vi.waitFor(() => expect(f.store.state.runs.find(run => run.id === first.id)!.status).toBe('failed'));
    const proposalId = randomUUID();
    f.execute.mockImplementation(async (input: Parameters<AgentEngine['execute']>[0]) => {
      if (outcome === 'failed') throw new Error('continuation failed');
      if (outcome === 'cancelled' || outcome === 'interrupted') {
        await new Promise<void>((_resolve, reject) =>
          input.signal.addEventListener('abort', () => reject(new Error('stopped')), { once: true }),
        );
        return;
      }
      if (outcome === 'applied') {
        const run = f.store.state.runs.at(-1)!;
        const task = f.store.state.tasks.find(task => task.id === run.taskId)!;
        task.delivery = 'applied_change';
        task.structured = true;
        task.result = {
          goalRevision: task.goalRevision,
          summary: 'Ready',
          satisfiedCriteria: task.criteria,
          unmetCriteria: [],
          proposalIds: [proposalId],
        };
        f.store.state.proposals.push({ ...f.proposal, id: proposalId, runId: run.id });
      }
      await input.checkResult!([{ role: 'assistant', content: [{ type: 'text', text: 'Delivered' }] }]);
      await input.emit('assistant_message', { text: 'Delivered' });
    });
    const second = await f.service.resume(actor, 'session', first.id, randomUUID());
    expect(f.store.state.tasks.find(task => task.id === first.taskId)!.runId).toBe(second.id);
    await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(2));
    if (outcome === 'cancelled') await f.service.cancel(actor, second.id);
    if (outcome === 'interrupted') {
      f.store.state.runs.find(run => run.id === second.id)!.leaseExpiresAt = new Date(0).toISOString();
      await f.service.snapshot(actor, f.store.state.conversation.id);
    }
    if (outcome === 'applied') {
      await vi.waitFor(() =>
        expect(f.store.state.runs.find(run => run.id === second.id)!.status).toBe('waiting_confirmation'),
      );
      await f.service.decide(actor, 'session', proposalId, f.proposal.digest, true, randomUUID());
    }
    const expectedRun = outcome === 'applied' ? 'completed' : outcome;
    await vi.waitFor(() => expect(f.store.state.runs.find(run => run.id === second.id)!.status).toBe(expectedRun));
    expect(f.store.state.tasks.find(task => task.id === first.taskId)!.status).toBe(
      outcome === 'cancelled' ? 'cancelled' : ['completed', 'applied'].includes(outcome) ? 'completed' : 'blocked',
    );
  },
);

it('does not let a late original proposal settlement overwrite the resumed active Task', async () => {
  const f = fixture();
  f.store.state.runs[0]!.status = 'completed';
  f.store.state.proposals = [];
  f.execute.mockRejectedValueOnce(new Error('first failed'));
  const first = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: 'Answer',
    contexts: [],
  });
  await vi.waitFor(() => expect(f.store.state.runs.find(run => run.id === first.id)!.status).toBe('failed'));
  f.execute.mockImplementation(
    async input =>
      new Promise<void>((_resolve, reject) =>
        input.signal.addEventListener('abort', () => reject(new Error('stopped')), { once: true }),
      ),
  );
  const second = await f.service.resume(actor, 'session', first.id, randomUUID());
  await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(2));
  const old = { ...f.proposal, id: randomUUID(), runId: first.id, status: 'executing' as const };
  f.store.state.proposals.push(old);
  await f.service.decide(actor, 'session', old.id, old.digest, true, randomUUID());
  expect(f.store.state.tasks.find(task => task.id === first.taskId)).toMatchObject({
    runId: second.id,
    status: 'active',
  });
  await f.service.cancel(actor, second.id);
});

it('admits a new read-only question without rejecting or queueing behind an old pending proposal', async () => {
  const f = fixture();
  const oldRun = f.store.state.runs[0]!;
  const response = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: '解释一下内容',
    contexts: [],
  });
  expect(response.interaction).toEqual({ mode: 'ask' });
  expect(response.status).toBe('running');
  await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
  expect(f.proposal.status).toBe('pending');
  expect(oldRun.status).toBe('waiting_confirmation');
  expect(f.execute.mock.calls[0]![0].tools.some((tool: KnowledgeTool) => tool.name === 'prepare_change')).toBe(false);
});
it('binds an editing target and refuses a second edit while an unrelated suggestion is pending', async () => {
  const f = fixture();
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph', attrs: { blockId: 'a' }, content: [{ type: 'text', text: '原文' }] }],
  };
  f.documents.get.mockImplementation(async () => ({ id: f.proposal.documentId, title: '标题', revision: 1, content }));
  await expect(
    f.service.send(actor, 'session', f.store.state.conversation.id, {
      clientOperationId: randomUUID(),
      text: '精简文章',
      mode: 'edit',
      contexts: [{ kind: 'document', documentId: f.proposal.documentId }],
    }),
  ).rejects.toThrow('pending proposal');
  expect(f.proposal.status).toBe('pending');
});
it.each(['research', 'auto'] as const)(
  'persists a %s clarification and resumes the same task only through an explicit matching reply',
  async mode => {
    const f = fixture();
    f.execute.mockImplementationOnce(async (input: Parameters<AgentEngine['execute']>[0]) => {
      await input.tools
        .find(tool => tool.name === 'ask_user')!
        .execute(
          { prompt: '详细还是简短？', options: [{ id: 'short', label: '简短' }] },
          { invocationId: 'clarification' },
        );
      const feedback = await input.checkResult!([
        { role: 'assistant', content: [{ type: 'text', text: '请选择篇幅' }] },
      ]);
      expect(feedback).toBeUndefined();
    });
    const first = await f.service.send(actor, 'session', f.store.state.conversation.id, {
      clientOperationId: randomUUID(),
      text: '说明原理',
      mode,
      contexts: [],
    });
    await vi.waitFor(() => expect(f.store.state.runs.find(run => run.id === first.id)!.status).toBe('completed'));
    const task = f.store.state.tasks.find(task => task.id === first.taskId)!;
    expect(task).toMatchObject({ status: 'waiting_input', question: { prompt: '详细还是简短？' } });
    const reply = await f.service.send(actor, 'session', f.store.state.conversation.id, {
      clientOperationId: randomUUID(),
      text: '简短',
      replyToTaskId: task.id,
      contexts: [],
    });
    expect(reply.taskId).toBe(first.taskId);
    expect(reply.interaction).toEqual(mode === 'auto' ? { mode, editUnavailableReason: 'no_target' } : { mode });
    expect(task.question).toBeUndefined();
    expect(task.goal).toBe('说明原理');
    await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(2));
    await expect(
      f.service.send(actor, 'session', f.store.state.conversation.id, {
        clientOperationId: randomUUID(),
        text: '重复回复',
        replyToTaskId: task.id,
        contexts: [],
      }),
    ).rejects.toThrow('no longer');
  },
);
it('rejects a clarification reply that attempts to upgrade the original capabilities', async () => {
  const f = fixture();
  f.proposal.status = 'expired';
  const original = f.store.state.runs[0]!;
  original.status = 'completed';
  original.interaction = { mode: 'ask' };
  f.store.state.tasks.push({
    id: original.taskId,
    runId: original.id,
    requestMessageId: randomUUID(),
    goal: '问题',
    goalRevision: 1,
    delivery: 'answer',
    structured: false,
    criteria: [],
    progress: [],
    status: 'waiting_input',
    question: { id: randomUUID(), prompt: '请补充' },
    modelRequests: 0,
    toolCalls: 0,
    repairCount: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  await expect(
    f.service.send(actor, 'session', f.store.state.conversation.id, {
      clientOperationId: randomUUID(),
      text: '改变权限',
      mode: 'edit',
      replyToTaskId: original.taskId,
      contexts: [],
    }),
  ).rejects.toThrow('capability mode');
  expect(f.store.state.tasks[0]!.question).toBeDefined();
});

it('rechecks queued editing capability at launch while letting queued read-only work pass an unresolved suggestion', async () => {
  const f = fixture();
  const original = f.store.state.runs[0]!;
  original.status = 'running';
  original.leaseExpiresAt = new Date(Date.now() + 30_000).toISOString();
  f.proposal.status = 'expired';
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph', attrs: { blockId: 'a' }, content: [{ type: 'text', text: '原文' }] }],
  };
  f.documents.get.mockImplementation(async () => ({ id: f.proposal.documentId, title: '标题', revision: 1, content }));
  const editing = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: '改文章',
    mode: 'edit',
    contexts: [{ kind: 'document', documentId: f.proposal.documentId }],
  });
  const reading = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: '解释一下',
    mode: 'ask',
    contexts: [],
  });
  expect(editing.status).toBe('queued');
  expect(reading.status).toBe('queued');
  original.status = 'waiting_confirmation';
  f.proposal.status = 'pending';
  await f.service.snapshot(actor, f.store.state.conversation.id);
  await vi.waitFor(() => expect(f.store.state.runs.find(run => run.id === reading.id)!.status).toBe('completed'));
  expect(f.store.state.runs.find(run => run.id === editing.id)!.status).toBe('queued');
  expect(f.execute).toHaveBeenCalledTimes(1);
  await f.service.decide(actor, 'session', f.proposal.id, f.proposal.digest, false);
  await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(2));
});
it('does not admit a clarification answer until the question-producing run has ended', async () => {
  const f = fixture();
  let release = () => {};
  const finishing = new Promise<void>(resolve => {
    release = resolve;
  });
  f.execute.mockImplementationOnce(async (input: Parameters<AgentEngine['execute']>[0]) => {
    await input.tools
      .find(tool => tool.name === 'ask_user')!
      .execute({ prompt: '请补充目标' }, { invocationId: 'still-generating' });
    await finishing;
  });
  const first = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: '解释一下',
    contexts: [],
  });
  try {
    await vi.waitFor(() => expect(f.store.state.tasks.find(task => task.id === first.taskId)!.question).toBeDefined());
    await expect(
      f.service.send(actor, 'session', f.store.state.conversation.id, {
        clientOperationId: randomUUID(),
        text: '补充',
        replyToTaskId: first.taskId,
        contexts: [],
      }),
    ).rejects.toThrow('question is ready');
    expect(f.store.state.tasks.find(task => task.id === first.taskId)!.question).toBeDefined();
  } finally {
    release();
  }
  await vi.waitFor(() => expect(f.store.state.runs.find(run => run.id === first.id)!.status).toBe('completed'));
});

it('ends a frozen editing conflict with a preserved blocker instead of repair, fake completion or unsafe resume', async () => {
  const f = fixture();
  f.proposal.status = 'expired';
  f.store.state.runs[0]!.status = 'completed';
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph', attrs: { blockId: 'a' }, content: [{ type: 'text', text: '原文' }] }],
  };
  let revision = 1;
  f.documents.get.mockImplementation(async () => ({ id: f.proposal.documentId, title: '标题', revision, content }));
  f.execute.mockImplementationOnce(async (input: Parameters<AgentEngine['execute']>[0]) => {
    revision = 2;
    await expect(
      input.tools
        .find(tool => tool.name === 'prepare_change')!
        .execute({ documentId: f.proposal.documentId, baseRevision: 2, summary: '改名', title: '新标题' }),
    ).rejects.toThrow('revision_conflict');
    const feedback = await input.checkResult!([
      { role: 'assistant', content: [{ type: 'text', text: '文章已改变，请重新发起编辑。' }] },
    ]);
    expect(feedback).toBeUndefined();
  });
  const response = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: '改名',
    mode: 'edit',
    contexts: [{ kind: 'document', documentId: f.proposal.documentId }],
  });
  await vi.waitFor(() => expect(f.store.state.runs.find(run => run.id === response.id)!.status).toBe('completed'));
  const task = f.store.state.tasks.find(task => task.id === response.taskId)!;
  expect(task).toMatchObject({
    status: 'blocked',
    repairCount: 0,
    check: { status: 'incomplete', blocker: { needsNewInteraction: true, expectedRevision: 2, baselineRevision: 1 } },
  });
  expect(f.change).not.toHaveBeenCalled();
  await expect(f.service.resume(actor, 'session', response.id, randomUUID())).rejects.toThrow('new editing request');
});

it('repairs a missing verified citation in a read-only answer using only this run actual tool messages', async () => {
  const f = fixture();
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph', attrs: { blockId: 'a' }, content: [{ type: 'text', text: '可靠证据' }] }],
  };
  f.documents.get.mockImplementation(async () => ({
    id: f.proposal.documentId,
    title: '来源文章',
    revision: 1,
    content,
  }));
  f.execute.mockImplementationOnce(async (input: Parameters<AgentEngine['execute']>[0]) => {
    const citation = (await input.tools
      .find(tool => tool.name === 'cite_document_block')!
      .execute({ documentId: f.proposal.documentId, blockId: 'a', quote: '可靠证据', revision: 1 })) as {
      sources: { url: string }[];
    };
    const messages: unknown[] = [
      {
        role: 'toolResult',
        toolName: 'cite_document_block',
        isError: false,
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              sources: [{ documentId: 'historical', title: '旧问题材料', url: '/documents/historical?block=z' }],
            }),
          },
        ],
      },
      { role: 'user', content: input.prompt },
      {
        role: 'toolResult',
        toolName: 'cite_document_block',
        isError: false,
        content: [{ type: 'text', text: JSON.stringify(citation) }],
      },
      { role: 'assistant', content: [{ type: 'text', text: '有可靠证据。' }] },
    ];
    expect(await input.checkResult!(messages)).toContain(citation.sources[0]!.url);
    messages.push({
      role: 'assistant',
      content: [{ type: 'text', text: `有可靠证据。[来源](${citation.sources[0]!.url})` }],
    });
    expect(await input.checkResult!(messages)).toBeUndefined();
  });
  const run = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    mode: 'ask',
    text: '证据在哪里？',
    contexts: [],
  });
  await vi.waitFor(() => expect(f.store.state.runs.find(item => item.id === run.id)!.status).toBe('completed'));
  expect(f.store.state.tasks.find(task => task.id === run.taskId)).toMatchObject({
    status: 'completed',
    repairCount: 1,
    check: { status: 'satisfied' },
  });
});
it('keeps missing citation delivery blocked after two repairs even when every criterion is self-reported satisfied', async () => {
  const f = fixture();
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph', attrs: { blockId: 'a' }, content: [{ type: 'text', text: '可靠证据' }] }],
  };
  f.documents.get.mockImplementation(async () => ({
    id: f.proposal.documentId,
    title: '来源文章',
    revision: 1,
    content,
  }));
  f.execute.mockImplementationOnce(async (input: Parameters<AgentEngine['execute']>[0]) => {
    const defined = (await input.tools
      .find(tool => tool.name === 'define_task')!
      .execute({ delivery: 'answer', criteria: ['全部来源已链接'], progress: [] })) as {
      goalRevision: number;
      criteria: string[];
    };
    await input.tools
      .find(tool => tool.name === 'submit_task_result')!
      .execute({
        goalRevision: defined.goalRevision,
        summary: '声称已完成',
        satisfiedCriteria: defined.criteria,
        unmetCriteria: [],
      });
    const citation = await input.tools
      .find(tool => tool.name === 'cite_document_block')!
      .execute({ documentId: f.proposal.documentId, blockId: 'a', quote: '可靠证据', revision: 1 });
    const messages: unknown[] = [
      { role: 'user', content: input.prompt },
      {
        role: 'toolResult',
        toolName: 'cite_document_block',
        isError: false,
        content: [{ type: 'text', text: JSON.stringify(citation) }],
      },
    ];
    for (let index = 0; index < 3; index++) {
      const answer = { role: 'assistant', content: [{ type: 'text', text: `缺少链接的回答${index}` }] };
      const feedback = await input.checkResult!([...messages, answer]);
      expect(Boolean(feedback)).toBe(index < 2);
    }
  });
  const run = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    mode: 'research',
    text: '综合来源',
    contexts: [],
  });
  await vi.waitFor(() => expect(f.store.state.runs.find(item => item.id === run.id)!.status).toBe('completed'));
  expect(f.store.state.tasks.find(task => task.id === run.taskId)).toMatchObject({
    status: 'blocked',
    repairCount: 2,
    check: { status: 'incomplete' },
    result: { unmetCriteria: [] },
  });
});

it.each(['recover', 'exhaust'] as const)(
  'keeps an unscoped citation boundary incomplete until raw current entries %s',
  async scenario => {
    const f = fixture();
    f.execute.mockImplementationOnce(async (input: Parameters<AgentEngine['execute']>[0]) => {
      const history = {
        role: 'toolResult',
        toolName: 'cite_document_block',
        isError: false,
        content: [
          {
            type: 'text',
            text: JSON.stringify({ sources: [{ documentId: 'old', title: '旧文章', url: '/documents/old?block=1' }] }),
          },
        ],
      };
      const answer = { role: 'assistant', content: [{ type: 'text', text: '当前回答' }] };
      const feedback = await input.checkResult!([history, answer]);
      expect(feedback).toContain('本轮输入边界');
      expect(feedback).not.toContain('/documents/old');
      if (scenario === 'recover') {
        expect(await input.checkResult!([{ role: 'user', content: input.prompt }, answer])).toBeUndefined();
      } else {
        for (let index = 1; index < 3; index++) {
          const next = { role: 'assistant', content: [{ type: 'text', text: `仍缺原始记录${index}` }] };
          expect(Boolean(await input.checkResult!([history, next]))).toBe(index < 2);
        }
      }
    });
    const run = await f.service.send(actor, 'session', f.store.state.conversation.id, {
      clientOperationId: randomUUID(),
      text: '当前独立问题',
      mode: 'ask',
      contexts: [],
    });
    await vi.waitFor(() => expect(f.store.state.runs.find(item => item.id === run.id)!.status).toBe('completed'));
    expect(f.store.state.tasks.find(task => task.id === run.taskId)).toMatchObject({
      status: scenario === 'recover' ? 'completed' : 'blocked',
      repairCount: scenario === 'recover' ? 1 : 2,
      check: { status: scenario === 'recover' ? 'satisfied' : 'incomplete' },
    });
  },
);

it('auto answers beside an unresolved proposal without forcing an edit task or a work method', async () => {
  const f = fixture();
  f.execute.mockImplementationOnce(async (input: Parameters<AgentEngine['execute']>[0]) => {
    const prepare = input.tools.find(tool => tool.name === 'prepare_change')!;
    await expect(
      prepare.execute({ documentId: f.proposal.documentId, baseRevision: 1, summary: '越过审批', title: '新标题' }),
    ).rejects.toMatchObject({ code: 'proposal_state_conflict' });
  });
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph', attrs: { blockId: 'a' }, content: [{ type: 'text', text: '原文' }] }],
  };
  f.documents.get.mockImplementation(async () => ({ id: f.proposal.documentId, title: '标题', revision: 1, content }));
  const run = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: '解释这篇文章',
    mode: 'auto',
    editTargetDocumentId: f.proposal.documentId,
    contexts: [{ kind: 'document', documentId: f.proposal.documentId }],
  });
  expect(run.interaction).toEqual({ mode: 'auto', documentId: f.proposal.documentId, baseRevision: 1 });
  expect(run.status).toBe('running');
  expect(f.store.state.tasks.find(task => task.id === run.taskId)).toMatchObject({
    delivery: 'answer',
    structured: false,
  });
  await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
  const input = f.execute.mock.calls[0]![0];
  expect(input.workMethod).toBeUndefined();
  expect(f.proposal.status).toBe('pending');
  expect(f.change).not.toHaveBeenCalled();
});

it('auto stale attached material is readable without an editing target or preparation tools', async () => {
  const f = fixture();
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph', attrs: { blockId: 'a' }, content: [{ type: 'text', text: '旧材料' }] }],
  };
  f.documents.get.mockImplementation(async () => ({ id: f.proposal.documentId, title: '标题', revision: 2, content }));
  const run = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: '解释旧材料',
    mode: 'auto',
    contexts: [{ kind: 'document', documentId: f.proposal.documentId, content, baseRevision: 1 }],
  });
  expect(run.interaction).toEqual({ mode: 'auto', editUnavailableReason: 'outdated_material' });
  await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
  const input = f.execute.mock.calls[0]![0];
  expect(input.prompt).toContain('outdated_material');
  expect(input.prompt).toContain('旧材料');
  expect(input.tools.some((tool: KnowledgeTool) => tool.name.startsWith('prepare_'))).toBe(false);
});

it('explicit auto proposal refinement inherits the original capability and target', async () => {
  const f = fixture();
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph', attrs: { blockId: 'a' }, content: [{ type: 'text', text: '建议' }] }],
  };
  f.documents.get.mockImplementation(async () => ({ id: f.proposal.documentId, title: '标题', revision: 1, content }));
  f.proposal.preview = { document: { title: '标题', content } };
  f.store.state.runs[0]!.interaction = { mode: 'auto', documentId: f.proposal.documentId, baseRevision: 1 };
  await expect(
    f.service.send(actor, 'session', f.store.state.conversation.id, {
      clientOperationId: randomUUID(),
      text: '再精简',
      mode: 'edit',
      refineProposalId: f.proposal.id,
      contexts: [],
    }),
  ).rejects.toThrow('capability mode');
  const run = await f.service.send(actor, 'session', f.store.state.conversation.id, {
    clientOperationId: randomUUID(),
    text: '再精简',
    refineProposalId: f.proposal.id,
    contexts: [],
  });
  expect(run.interaction).toEqual({ mode: 'auto', documentId: f.proposal.documentId, baseRevision: 1 });
  expect(f.store.state.tasks.find(task => task.id === run.taskId)).toMatchObject({
    delivery: 'proposal',
    structured: true,
  });
  await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
  expect(f.execute.mock.calls[0]![0].workMethod).toBeUndefined();
  expect(f.execute.mock.calls[0]![0].prompt).toContain('read_proposal');
});
