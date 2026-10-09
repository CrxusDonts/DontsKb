import { randomUUID } from 'node:crypto';
import type { ActorContext } from '@dontskb/shared';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import {
  agentAssetReferences,
  agentConversations,
  agentMessageContexts,
  agentMessages,
  agentOperations,
  agentProposals,
  agentRuns,
  assets,
} from '../../../../../src/db/schema';
import type { AgentRun } from '../../../../../src/modules/agent/domain/agent-state';
import { DrizzleAgentStore } from '../../../../../src/modules/agent/infrastructure/drizzle-agent-store';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

const client = createDatabaseClient(requireIntegrationDatabaseUrl());
const store = new DrizzleAgentStore(client.db);
afterAll(() => client.close());
async function fixture() {
  const actor = { userId: randomUUID(), workspaceId: randomUUID() } as ActorContext;
  const now = new Date();
  const id = randomUUID();
  await seedWorkspaceOwner(client.db, {
    userId: actor.userId,
    workspaceId: actor.workspaceId,
    userName: 'Agent storage test',
    workspaceName: 'Agent storage',
    now,
    member: true,
  });
  await store.create(actor, id, 'Relational conversation');
  const run = makeRun(id);
  await appendRun(actor, id, run);
  return { actor, id, run };
}
function makeRun(id: string): AgentRun {
  return {
    id: randomUUID(),
    taskId: randomUUID(),
    conversationId: id,
    clientOperationId: randomUUID(),
    sessionId: randomUUID(),
    status: 'running',
    modelId: 'test',
    networkEnabled: false,
    traceId: randomUUID(),
    createdAt: new Date().toISOString(),
    leaseOwner: 'test-worker',
    leaseExpiresAt: new Date(Date.now() + 120000).toISOString(),
    fencingToken: 1,
  };
}
async function appendRun(actor: ActorContext, id: string, run: AgentRun) {
  await store.mutate(actor, id, state => {
    state.runs.push(run);
    state.messages.push({
      id: randomUUID(),
      runId: run.id,
      role: 'user',
      text: 'find this message',
      contexts: [{ kind: 'selection', text: 'frozen selection' }],
      createdAt: run.createdAt,
    });
  });
}
it('projects relational state, scopes lookup/search and rejects cross-conversation relationships', async () => {
  const { actor, id, run } = await fixture();
  const other = await fixture();
  expect((await store.read(actor, id)).messages[0]?.contexts).toEqual([
    { kind: 'selection', text: 'frozen selection' },
  ]);
  expect(await store.read(actor, id)).not.toHaveProperty('checkpoints');
  expect((await store.list(actor, 'find this', false)).items.map(row => row.id)).toEqual([id]);
  expect(await store.findRun(actor, run.id)).toBe(id);
  await expect(store.read(other.actor, id)).rejects.toThrow('Conversation not found');
  await expect(store.findRun(other.actor, run.id)).rejects.toThrow();
  await expect(
    client.db.insert(agentMessages).values({
      id: randomUUID(),
      conversationId: other.id,
      runId: run.id,
      sequence: 99,
      role: 'assistant',
      text: 'wrong scope',
      createdAt: new Date(),
    }),
  ).rejects.toThrow();
  await expect(
    client.db.insert(agentProposals).values({
      id: randomUUID(),
      conversationId: other.id,
      runId: run.id,
      sequence: 1,
      documentId: randomUUID(),
      baseRevision: 1,
      digest: 'x',
      summary: 'x',
      request: {},
      preview: {},
      status: 'pending',
      expiresAt: new Date(),
    }),
  ).rejects.toThrow();
  await expect(appendRun(actor, id, { ...makeRun(id), clientOperationId: run.clientOperationId })).rejects.toThrow();
});
it('writes only hot rows, serializes event sequences and rejects stale lease owners/fences', async () => {
  const { actor, id, run } = await fixture();
  const versions = () =>
    client.db.execute(sql`select id, xmin::text as version from agent_messages where conversation_id = ${id}::uuid`);
  const before = (await versions()).rows;
  await Promise.all(
    Array.from({ length: 12 }, (_, i) => store.emitRunEvent(actor, id, run, 'text_delta', { text: String(i) })),
  );
  await store.renewLease(actor, id, run);
  expect((await versions()).rows).toEqual(before);
  expect((await store.events(actor, id, 0)).map(event => event.sequence)).toEqual(
    Array.from({ length: 12 }, (_, i) => i + 1),
  );
  await store.emitRunEvent(actor, id, run, 'model_status', {
    spanId: 'model-1',
    usage: { inputTokens: 2, outputTokens: 3, totalTokens: 5 },
  });
  await store.emitRunEvent(actor, id, run, 'model_status', {
    spanId: 'model-1',
    usage: { inputTokens: 3, outputTokens: 4, totalTokens: 7, cacheReadTokens: 2, cacheWriteTokens: 0 },
  });
  await store.emitRunEvent(actor, id, run, 'assistant_message', { text: 'answer' });
  const state = await store.read(actor, id);
  expect(state.runs[0]?.timeline).toHaveLength(1);
  expect(state.runs[0]?.usage).toEqual({
    inputTokens: 3,
    outputTokens: 4,
    totalTokens: 7,
    cacheReadTokens: 2,
    cacheWriteTokens: 0,
  });
  expect(state.messages.at(-1)?.text).toBe('answer');
  for (const stale of [
    { ...run, leaseOwner: 'other' },
    { ...run, fencingToken: 2 },
  ]) {
    await expect(store.renewLease(actor, id, stale)).rejects.toThrow('lease');
    await expect(store.emitRunEvent(actor, id, stale, 'text_delta', {})).rejects.toThrow('lease');
  }
  await client.db
    .update(agentRuns)
    .set({ leaseExpiresAt: new Date(0) })
    .where(eq(agentRuns.id, run.id));
  await expect(store.renewLease(actor, id, run)).rejects.toThrow('lease');
});
it('preserves immutable previews and messages across approvals and rolls back failed mutations', async () => {
  const { actor, id, run } = await fixture();
  const proposalId = randomUUID();
  await store.mutate(actor, id, state => {
    state.proposals.push({
      id: proposalId,
      runId: run.id,
      documentId: randomUUID(),
      baseRevision: 1,
      digest: 'digest',
      summary: 'preview',
      request: { a: 1 },
      preview: { a: 1 },
      status: 'pending',
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    });
  });
  const before = await client.db.execute(
    sql`select xmin::text as version from agent_proposals where id = ${proposalId}::uuid`,
  );
  await store.mutate(actor, id, state => {
    state.runs[0]!.status = 'waiting_confirmation';
  });
  expect(
    (await client.db.execute(sql`select xmin::text as version from agent_proposals where id = ${proposalId}::uuid`))
      .rows,
  ).toEqual(before.rows);
  await store.mutate(actor, id, state => {
    state.proposals[0]!.status = 'applied';
    state.proposals[0]!.receipt = { resultingRevision: 2 };
  });
  expect((await store.read(actor, id)).proposals[0]).toMatchObject({
    preview: { a: 1 },
    receipt: { resultingRevision: 2 },
    status: 'applied',
  });
  await expect(
    store.mutate(actor, id, (state, emit) => {
      state.proposals[0]!.preview = { altered: true };
      emit('invalid', run.id);
    }),
  ).rejects.toThrow('immutable');
  expect(await store.events(actor, id, 0)).toEqual([]);
});
it('cascades conversation rows while retaining independent operation receipts', async () => {
  const { actor, id, run } = await fixture();
  const resumed = { ...makeRun(id), resumedFrom: run.id };
  await appendRun(actor, id, resumed);
  const operationKey = randomUUID();
  await client.db.insert(agentOperations).values({
    workspaceId: actor.workspaceId,
    actorId: actor.userId,
    operationKey,
    requestHash: 'hash',
    response: { applied: true },
    createdAt: new Date(),
  });
  await expect(store.remove(actor, id)).rejects.toThrow('Stop active');
  await store.mutate(actor, id, state => {
    state.runs.forEach(current => {
      current.status = 'completed';
    });
  });
  await store.remove(actor, id);
  expect(await client.db.select().from(agentConversations).where(eq(agentConversations.id, id))).toHaveLength(0);
  for (const table of [agentRuns, agentMessages, agentMessageContexts]) {
    const column = table.conversationId;
    expect(await client.db.select().from(table).where(eq(column, id))).toHaveLength(0);
  }
  expect(
    await client.db
      .select()
      .from(agentOperations)
      .where(and(eq(agentOperations.workspaceId, actor.workspaceId), eq(agentOperations.operationKey, operationKey))),
  ).toHaveLength(1);
});
it('serializes lease renewal with control projections so a stale snapshot cannot revoke a renewed run', async () => {
  const { actor, id, run } = await fixture();
  let enter!: () => void;
  const entered = new Promise<void>(resolve => {
    enter = resolve;
  });
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  const control = store.mutate(actor, id, async state => {
    enter();
    await gate;
    state.conversation.title = 'Controlled';
  });
  await entered;
  let renewed = false;
  const renewal = store.renewLease(actor, id, run).then(() => {
    renewed = true;
  });
  try {
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(renewed).toBe(false);
  } finally {
    release();
    await Promise.all([control, renewal]);
  }
  expect((await store.read(actor, id)).runs[0]?.status).toBe('running');
  expect(renewed).toBe(true);
});

it('stores artifact revisions separately while control snapshots only carry bounded metadata', async () => {
  const { actor, id, run } = await fixture();
  const state = await store.read(actor, id);
  const request = state.messages[0]!;
  await store.mutateControl(actor, id, current => {
    current.tasks.push({
      id: run.taskId,
      runId: run.id,
      requestMessageId: request.id,
      goal: '研究材料',
      goalRevision: 1,
      delivery: 'answer',
      structured: true,
      criteria: ['完成'],
      progress: [],
      status: 'active',
      modelRequests: 0,
      toolCalls: 0,
      repairCount: 0,
      createdAt: run.createdAt,
      updatedAt: run.createdAt,
    });
  });
  const artifactId = randomUUID();
  const first = await store.appendTaskArtifact(actor, id, run, {
    id: artifactId,
    taskId: run.taskId,
    kind: 'note',
    title: '笔记',
    content: '第一版',
  });
  const second = await store.appendTaskArtifact(actor, id, run, {
    id: artifactId,
    taskId: run.taskId,
    kind: 'note',
    title: '笔记',
    content: '第二版',
  });
  expect([first.revision, second.revision]).toEqual([1, 2]);
  expect(
    (await store.readControl(actor, id, { runId: run.id, includeActive: false, includeArtifacts: true })).artifacts,
  ).toEqual([
    expect.objectContaining({ id: artifactId, revision: 1, size: 3 }),
    expect.objectContaining({ id: artifactId, revision: 2, size: 3 }),
  ]);
  expect(
    (
      await store.readControl(actor, id, { runId: run.id, includeActive: false, includeArtifacts: true })
    ).artifacts.every(item => item.content === undefined),
  ).toBe(true);
  expect(await store.readTaskArtifact(actor, id, run.taskId, artifactId, 2)).toEqual(
    expect.objectContaining({ content: '第二版', revision: 2 }),
  );
});

it('seeks message pages without overlap during append and isolates cursors and owners', async () => {
  const { actor, id, run } = await fixture();
  const other = await fixture();
  await store.mutate(actor, id, state => {
    for (let i = 0; i < 65; i++)
      state.messages.push({
        id: randomUUID(),
        runId: run.id,
        role: 'assistant',
        text: `message-${i}`,
        contexts: [{ kind: 'selection', text: `context-${i}` }],
        createdAt: new Date().toISOString(),
      });
  });
  const full = await store.read(actor, id);
  const snapshot = await store.readSnapshot(actor, id);
  expect(snapshot.messages).toEqual(full.messages.slice(-30));
  expect(snapshot.nextMessageCursor).toBe(snapshot.messages[0]!.id);
  const [older] = await Promise.all([
    store.readMessagePage(actor, id, snapshot.nextMessageCursor!),
    store.emitRunEvent(actor, id, run, 'assistant_message', { text: 'concurrent append' }),
  ]);
  expect(older.items).toEqual(full.messages.slice(6, 36));
  const first = await store.readMessagePage(actor, id, older.nextCursor!);
  expect(first.items).toEqual(full.messages.slice(0, 6));
  expect(first.nextCursor).toBeNull();
  expect(new Set([...first.items, ...older.items, ...snapshot.messages].map(m => m.id)).size).toBe(66);
  expect((await store.readSnapshot(actor, id)).messages.at(-1)?.text).toBe('concurrent append');
  await expect(store.readMessagePage(other.actor, id)).rejects.toThrow('Conversation not found');
  await expect(
    store.readMessagePage(actor, id, (await store.read(other.actor, other.id)).messages[0]!.id),
  ).rejects.toThrow('cursor');
  await expect(store.readMessagePage(actor, id, randomUUID())).rejects.toThrow('cursor');
  await expect(store.readMessagePage(actor, id, 'bad')).rejects.toThrow('cursor');
  for (const limit of [0, 101, 1.5])
    await expect(store.readMessagePage(actor, id, undefined, limit)).rejects.toThrow('limit');
  expect((await store.readMessagePage(actor, id, undefined, 1)).items).toHaveLength(1);
  expect((await store.readControl(actor, id)).messages).toEqual([]);
  await store.mutateControl(actor, id, state => {
    state.conversation.title = 'Renamed';
  });
  expect((await store.read(actor, id)).messages).toHaveLength(67);
  await expect(
    store.mutateControl(actor, id, state => {
      state.messages.push(full.messages[0]!);
    }),
  ).rejects.toThrow('cannot write messages');
});

it('retains historical attachment references when a control mutation expires a proposal', async () => {
  const { actor, id, run } = await fixture();
  const assetId = randomUUID();
  await client.db.insert(assets).values({
    id: assetId,
    workspaceId: actor.workspaceId,
    uploadedBy: actor.userId,
    filename: 'a.txt',
    mimeType: 'text/plain',
    size: 1,
    sha256: 'a'.repeat(64),
    storageKey: `tests/${assetId}`,
    createdAt: new Date(),
  });
  await store.mutate(actor, id, state => {
    state.messages.push({
      id: randomUUID(),
      runId: run.id,
      role: 'user',
      text: 'Attachment',
      contexts: [{ kind: 'asset', assetId }],
      createdAt: new Date().toISOString(),
    });
    state.proposals.push({
      id: randomUUID(),
      runId: run.id,
      documentId: randomUUID(),
      baseRevision: 1,
      digest: 'test',
      summary: 'Preview',
      request: {},
      preview: {},
      status: 'pending',
      expiresAt: new Date().toISOString(),
    });
  });
  await store.mutateControl(actor, id, state => {
    state.proposals[0]!.status = 'expired';
  });
  expect(
    await client.db
      .select({ assetId: agentAssetReferences.assetId })
      .from(agentAssetReferences)
      .where(eq(agentAssetReferences.conversationId, id)),
  ).toEqual([{ assetId }]);
  expect((await store.read(actor, id)).messages.at(-1)?.contexts).toEqual([{ kind: 'asset', assetId }]);
});

it('bounds runtime and history projections while retaining old unresolved work and targeted replay', async () => {
  const { actor, id, run } = await fixture();
  const history = Array.from({ length: 40 }, () => ({ ...makeRun(id), status: 'completed' as const }));
  const proposals = history.map((item, index) => ({
    id: randomUUID(),
    runId: item.id,
    documentId: randomUUID(),
    baseRevision: 1,
    digest: `digest-${index}`,
    summary: `proposal-${index}`,
    request: { original: index },
    preview: {},
    status:
      index === 0
        ? ('pending' as const)
        : index === 1
          ? ('executing' as const)
          : index === 2
            ? ('applied' as const)
            : ('expired' as const),
    expiresAt: new Date(Date.now() + 60000).toISOString(),
    ...(index === 2
      ? { receipt: { revision: 2 }, decisionOperationId: randomUUID(), decisionHash: 'decision-hash' }
      : {}),
  }));
  await store.mutate(actor, id, state => {
    for (const [index, item] of history.entries()) {
      state.runs.push({ ...item, timeline: [{ spanId: randomUUID(), type: 'tool_status', status: 'completed' }] });
      const messageId = randomUUID();
      state.messages.push({
        id: messageId,
        runId: item.id,
        role: 'user',
        text: `history-${index}`,
        contexts: [],
        createdAt: item.createdAt,
      });
      state.tasks.push({
        id: item.taskId,
        runId: item.id,
        requestMessageId: messageId,
        goal: `history-${index}`,
        goalRevision: 1,
        delivery: 'answer',
        structured: false,
        criteria: [],
        progress: [],
        status: 'completed',
        modelRequests: 0,
        toolCalls: 0,
        repairCount: 0,
        createdAt: item.createdAt,
        updatedAt: item.createdAt,
      });
    }
    state.proposals.push(...proposals);
  });
  const control = await store.readControl(actor, id);
  expect(control.runs.map(item => item.id)).toEqual([run.id, history[0]!.id, history[1]!.id]);
  expect(control.runs.every(item => item.timeline === undefined)).toBe(true);
  expect(control.tasks).toHaveLength(2);
  expect(control.proposals.map(item => item.id)).toEqual(proposals.slice(0, 2).map(item => item.id));
  const replay = await store.readControl(actor, id, {
    clientOperationId: history[2]!.clientOperationId,
    includeActive: false,
  });
  expect(replay.runs.map(item => item.id)).toEqual([history[2]!.id]);
  expect(replay.proposals[0]).toMatchObject(proposals[2]!);
  await store.mutateControl(
    actor,
    id,
    state => {
      expect(state.runs).toHaveLength(1);
      expect(state.proposals[0]).toMatchObject(proposals[2]!);
      state.runs[0]!.errorCode = 'targeted';
    },
    { proposalId: proposals[2]!.id, includeActive: false },
  );
  const receipts = await store.readProposalReceipts(actor, id);
  expect(receipts).toHaveLength(40);
  expect(receipts[2]).toMatchObject({ id: proposals[2]!.id, receipt: { revision: 2 } });
  expect(receipts[2]).not.toHaveProperty('preview');
  expect(receipts[2]).not.toHaveProperty('request');
  const snapshot = await store.readSnapshot(actor, id);
  expect(snapshot.messages).toHaveLength(30);
  expect(snapshot.runs).toHaveLength(33);
  expect(snapshot.runs.some(item => item.id === history[2]!.id)).toBe(false);
  expect(snapshot.proposals).toHaveLength(32);
  const older = await store.readMessagePage(actor, id, snapshot.nextMessageCursor!);
  expect(older.runs).toHaveLength(11);
  expect(older.runs.find(item => item.id === history[2]!.id)).toMatchObject({
    errorCode: 'targeted',
    timeline: expect.any(Array),
  });
  expect(older.proposals).toHaveLength(10);
  expect(older.tasks).toHaveLength(10);
  expect(older.nextCursor).toBeNull();
  expect((await store.read(actor, id)).runs).toHaveLength(41);
  const newProposal = { ...proposals[0]!, id: randomUUID(), runId: run.id };
  await store.mutateControl(
    actor,
    id,
    state => {
      state.proposals.push(newProposal);
    },
    { runId: run.id, includeActive: false },
  );
  const ordered = await client.db
    .select()
    .from(agentProposals)
    .where(eq(agentProposals.conversationId, id))
    .orderBy(agentProposals.sequence);
  expect(ordered.at(-1)?.id).toBe(newProposal.id);
  expect(ordered.at(-1)?.sequence).toBe(40);
});

it('does not lock unrelated completed runs when mutating active control', async () => {
  const { actor, id, run } = await fixture();
  const historical = { ...makeRun(id), status: 'completed' as const };
  await appendRun(actor, id, historical);
  let enter!: () => void;
  const entered = new Promise<void>(resolve => {
    enter = resolve;
  });
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  const control = store.mutateControl(actor, id, async state => {
    expect(state.runs.map(item => item.id)).toEqual([run.id]);
    enter();
    await gate;
    state.conversation.title = 'Scoped control';
  });
  await entered;
  try {
    await client.db.transaction(async tx => {
      await tx.execute(sql`select id from agent_runs where id = ${historical.id} for update nowait`);
    });
  } finally {
    release();
    await control;
  }
});

it('keeps explicitly required receipts from earlier task runs in control state without their timeline', async () => {
  const { actor, id, run } = await fixture();
  const previous = { ...makeRun(id), taskId: run.taskId, status: 'completed' as const };
  const proposalId = randomUUID();
  await store.mutate(actor, id, state => {
    state.runs.push({ ...previous, timeline: [{ spanId: randomUUID(), status: 'completed' }] });
    state.proposals.push({
      id: proposalId,
      runId: previous.id,
      documentId: randomUUID(),
      baseRevision: 1,
      digest: 'digest',
      summary: 'Earlier task receipt',
      request: {},
      preview: {},
      status: 'applied',
      receipt: { revision: 2 },
      expiresAt: new Date().toISOString(),
    });
    state.tasks.push({
      id: run.taskId,
      runId: run.id,
      requestMessageId: state.messages[0]!.id,
      goal: 'Continue',
      goalRevision: 1,
      delivery: 'applied_change',
      structured: true,
      criteria: [],
      progress: [],
      status: 'active',
      result: {
        goalRevision: 1,
        summary: 'Delivered',
        satisfiedCriteria: [],
        unmetCriteria: [],
        proposalIds: [proposalId],
      },
      modelRequests: 0,
      toolCalls: 0,
      repairCount: 0,
      createdAt: run.createdAt,
      updatedAt: run.createdAt,
    });
  });
  const projected = await store.readControl(actor, id);
  expect(projected.proposals).toHaveLength(1);
  expect(projected.proposals[0]).toMatchObject({ id: proposalId, receipt: { revision: 2 } });
  expect(projected.runs.find(item => item.id === previous.id)).not.toHaveProperty('timeline');
  const budget = await store.readControl(actor, id, { runId: run.id, includeActive: false, includeProposals: false });
  expect(budget.runs.map(item => item.id)).toEqual([run.id]);
  expect(budget.proposals).toEqual([]);
});

it('returns an authoritative cursor and only unfinished active text at that snapshot', async () => {
  const { actor, id, run } = await fixture();
  await store.emitRunEvent(actor, id, run, 'text_delta', { text: 'old answer' });
  await store.emitRunEvent(actor, id, run, 'assistant_message', { text: 'old answer' });
  await store.mutateControl(actor, id, state => {
    state.runs[0]!.status = 'completed';
  });
  const active = makeRun(id);
  await appendRun(actor, id, active);
  await store.emitRunEvent(actor, id, active, 'text_delta', { text: '未完成' });
  await store.emitRunEvent(actor, id, active, 'text_delta', { text: '回答' });
  const snapshot = await store.readSnapshot(actor, id);
  expect(snapshot.live).toEqual({ [active.id]: '未完成回答' });
  expect(await store.events(actor, id, snapshot.sequence)).toEqual([]);
  await store.emitRunEvent(actor, id, active, 'text_delta', { text: '继续' });
  expect(await store.events(actor, id, snapshot.sequence)).toMatchObject([
    { type: 'text_delta', payload: { text: '继续' } },
  ]);
  await store.emitRunEvent(actor, id, active, 'assistant_message', { text: '未完成回答继续' });
  expect((await store.readSnapshot(actor, id)).live).toEqual({});
});

it('restores the latest replacement and response phase without joining discarded drafts', async () => {
  const { actor, id, run } = await fixture();
  await store.emitRunEvent(actor, id, run, 'text_delta', { text: '丢弃草稿' });
  await store.emitRunEvent(actor, id, run, 'text_replace', { text: '修正' });
  await store.emitRunEvent(actor, id, run, 'text_delta', { text: '回答' });
  await store.emitRunEvent(actor, id, run, 'response_phase', { phase: 'checking' });
  const snapshot = await store.readSnapshot(actor, id);
  expect(snapshot.live).toEqual({ [run.id]: '修正回答' });
  expect(snapshot.responsePhases).toEqual({ [run.id]: 'checking' });
  await store.emitRunEvent(actor, id, run, 'assistant_message', { text: '修正回答' });
  expect((await store.readSnapshot(actor, id)).live).toEqual({});
});

it.each([false, true])('settles legacy approval from persisted final delivery with unmet=%s', async unmet => {
  const { AgentProposalService } = await import('../../../../../src/modules/agent/application/agent-proposal-service');
  const { actor, id, run } = await fixture();
  await store.emitRunEvent(actor, id, run, 'assistant_message', { text: '这是已交付的建议稿。' });
  const proposalId = randomUUID();
  await store.mutate(actor, id, state => {
    state.runs[0]!.status = 'waiting_confirmation';
    state.tasks.push({
      id: run.taskId,
      runId: run.id,
      requestMessageId: state.messages[0]!.id,
      goal: '修改标题',
      goalRevision: 1,
      delivery: 'applied_change',
      structured: true,
      criteria: ['完整'],
      progress: [],
      status: 'waiting_confirmation',
      result: {
        goalRevision: 1,
        summary: '完成',
        satisfiedCriteria: unmet ? [] : ['完整'],
        unmetCriteria: unmet ? ['完整'] : [],
        proposalIds: [proposalId],
      },
      check: { goalRevision: 1, boundaryKey: 'legacy', status: 'satisfied', checkedAt: new Date().toISOString() },
      modelRequests: 1,
      toolCalls: 1,
      repairCount: 0,
      createdAt: run.createdAt,
      updatedAt: run.createdAt,
    });
    state.proposals.push({
      id: proposalId,
      runId: run.id,
      documentId: randomUUID(),
      baseRevision: 1,
      digest: 'legacy',
      summary: '改标题',
      request: { baseRevision: 1, idempotencyKey: randomUUID(), title: 'new', operations: [] },
      preview: {},
      status: 'pending',
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    });
  });
  const decisions = new DrizzleAgentStore(client.db);
  decisions.authorize = async () => true;
  const service = new AgentProposalService(decisions, {
    change: async () => ({ resultingRevision: 2 }),
  } as unknown as import('../../../../../src/modules/knowledge/application/document-changes-service').DocumentChangesService);
  await service.decide(actor, run.sessionId, proposalId, 'legacy', true, randomUUID(), async () => {});
  expect((await store.read(actor, id)).tasks[0]!.status).toBe(unmet ? 'blocked' : 'completed');
});

it('persists the latest Task Run through the real resume entry and targeted rereads', async () => {
  const { vi } = await import('vitest');
  const { AgentService } = await import('../../../../../src/modules/agent/application/agent-service');
  const { AgentProposalService } = await import('../../../../../src/modules/agent/application/agent-proposal-service');
  const { actor, id } = await fixture();
  const sessionId = randomUUID();
  await store.mutateControl(actor, id, state => {
    state.runs[0]!.status = 'completed';
  });
  const decisions = new DrizzleAgentStore(client.db);
  decisions.authorize = async () => true;
  const config = {
    defaultModelId: 'test',
    connections: [
      {
        id: 'connection',
        baseUrl: 'https://example.test',
        apiKey: 'synthetic',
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
  const execute = vi
    .fn<import('../../../../../src/modules/agent/application/agent-engine').AgentEngine['execute']>()
    .mockRejectedValueOnce(new Error('first run failed'))
    .mockImplementation(async input => {
      await input.checkResult!([{ role: 'assistant', content: [{ type: 'text', text: 'Done' }] }]);
      await input.emit('assistant_message', { text: 'Done' });
    });
  const changes =
    {} as import('../../../../../src/modules/knowledge/application/document-changes-service').DocumentChangesService;
  const service = new AgentService(
    decisions,
    { execute },
    {
      getRuntime: async () => config,
    } as unknown as import('../../../../../src/modules/settings/application/settings-service').SettingsService,
    {} as import('../../../../../src/modules/knowledge/application/document-service').DocumentService,
    changes,
    {} as import('../../../../../src/modules/search/application/search-service').SearchService,
    new AgentProposalService(decisions, changes),
  );
  try {
    const first = await service.send(actor, sessionId, id, {
      clientOperationId: randomUUID(),
      text: 'Answer',
      contexts: [],
    });
    await vi.waitFor(async () =>
      expect((await decisions.readControl(actor, id, { runId: first.id, includeActive: false })).runs[0]!.status).toBe(
        'failed',
      ),
    );
    const second = await service.resume(actor, sessionId, first.id, randomUUID());
    await vi.waitFor(async () =>
      expect((await decisions.readControl(actor, id, { runId: second.id, includeActive: false })).runs[0]!.status).toBe(
        'completed',
      ),
    );
    const task = (await decisions.readControl(actor, id, { runId: first.id, includeActive: false })).tasks.find(
      task => task.id === first.taskId,
    )!;
    expect(task.runId).toBe(second.id);
    expect(
      (await client.db.execute(sql`select run_id from agent_tasks where id = ${first.taskId}::uuid`)).rows,
    ).toEqual([{ run_id: second.id }]);
    expect(task.status).toBe('completed');
    expect((await store.read(actor, id)).tasks.find(task => task.id === first.taskId)!.runId).toBe(second.id);
  } finally {
    await service.onModuleDestroy();
  }
});

it('persists purposes across replay and rename, filters before pagination and isolates history cursors', async () => {
  const actor = await seedWorkspaceOwner(client.db, { member: true });
  const ids: string[] = [];
  const now = new Date();
  for (let i = 0; i < 35; i++) {
    const id = randomUUID();
    ids.push(id);
    await store.create(actor, id, `shared ${i}`);
    await client.db
      .update(agentConversations)
      .set({ updatedAt: new Date(now.getTime() - i * 1000) })
      .where(eq(agentConversations.id, id));
  }
  const taskId = randomUUID(),
    captureId = randomUUID();
  await store.create(actor, taskId, 'shared blog', 'blog_metadata');
  await store.create(actor, captureId, 'shared capture', 'capture_enrichment');
  const service = new (
    await import('../../../../../src/modules/agent/application/agent-conversation-service')
  ).AgentConversationService(store);
  await service.update(actor, taskId, { title: '重命名任务' });
  expect((await store.create(actor, taskId, '重放标题', 'chat')).purpose).toBe('blog_metadata');
  expect((await store.readSnapshot(actor, taskId)).conversation).toMatchObject({
    title: '重命名任务',
    purpose: 'blog_metadata',
  });
  const first = await store.list(actor, 'shared', false, undefined, 'chat');
  expect(first.items.map(row => row.id)).toEqual(ids.slice(0, 30));
  expect(first.items.every(row => row.purpose === 'chat')).toBe(true);
  const second = await store.list(actor, 'shared', false, first.nextCursor!, 'chat');
  expect(second.items.map(row => row.id)).toEqual(ids.slice(30));
  expect(second.nextCursor).toBeNull();
  expect(new Set((await store.list(actor, '', false, undefined, 'tasks')).items.map(row => row.id))).toEqual(
    new Set([taskId, captureId]),
  );
  expect((await store.list(actor, '重命名', false, undefined, 'tasks')).items.map(row => row.id)).toEqual([taskId]);
  expect((await store.list(actor, '重命名', false)).items.map(row => row.id)).toEqual([taskId]);
  await expect(store.list(actor, '', false, taskId, 'chat')).rejects.toThrow('cursor');
  await expect(store.list(actor, '', false, ids[0], 'tasks')).rejects.toThrow('cursor');
  await expect(store.list(actor, '', false, randomUUID(), 'chat')).rejects.toThrow('cursor');
  const stranger = await seedWorkspaceOwner(client.db, { member: true });
  await expect(store.list(stranger, '', false, ids[0], 'chat')).rejects.toThrow('cursor');
  const differentWorkspace = { ...actor, workspaceId: stranger.workspaceId };
  await expect(store.list(differentWorkspace, '', false, ids[0], 'chat')).rejects.toThrow('cursor');
  await service.update(actor, taskId, { archived: true });
  await expect(store.list(actor, '', false, taskId, 'tasks')).rejects.toThrow('cursor');
  expect((await store.list(actor, '', true, undefined, 'tasks')).items[0]?.purpose).toBe('blog_metadata');
  await expect(
    client.db.insert(agentConversations).values({
      id: randomUUID(),
      workspaceId: actor.workspaceId,
      userId: actor.userId,
      title: '非法',
      purpose: 'unsupported' as 'chat',
      createdAt: now,
      updatedAt: now,
    }),
  ).rejects.toThrow();
});

it('retains PostgreSQL timestamp precision when seeking legacy conversation pages', async () => {
  const actor = await seedWorkspaceOwner(client.db, { member: true });
  const ids: string[] = [];
  for (let i = 0; i < 32; i++) {
    const id = randomUUID();
    ids.push(id);
    await store.create(actor, id, 'Legacy precise time');
    await client.db
      .update(agentConversations)
      .set({ updatedAt: sql`'2026-10-08T00:00:00Z'::timestamptz + ${i} * interval '1 microsecond'` })
      .where(eq(agentConversations.id, id));
  }
  const first = await store.list(actor, '', false, undefined, 'chat');
  expect(first.items.map(row => row.id)).toEqual(ids.slice(2).reverse());
  const second = await store.list(actor, '', false, first.nextCursor!, 'chat');
  expect(second.items.map(row => row.id)).toEqual(ids.slice(0, 2).reverse());
});

it('round-trips immutable edit capabilities and pending clarification through snapshot, history and scoped task projections', async () => {
  const { actor, id, run } = await fixture();
  const interaction = {
    mode: 'edit' as const,
    documentId: randomUUID(),
    baseRevision: 7,
    selectionRanges: [{ blockId: 'p', from: 2, to: 4, selectedText: '重复' }],
  };
  const question = { id: randomUUID(), prompt: '选择篇幅', options: [{ id: 'short', label: '精简' }] };
  await store.mutate(actor, id, state => {
    state.runs[0]!.interaction = interaction;
    state.tasks.push({
      id: run.taskId,
      runId: run.id,
      requestMessageId: state.messages[0]!.id,
      goal: '精简选区',
      goalRevision: 1,
      delivery: 'proposal',
      structured: true,
      criteria: ['范围不变'],
      progress: [],
      status: 'waiting_input',
      question,
      modelRequests: 1,
      toolCalls: 1,
      repairCount: 0,
      createdAt: run.createdAt,
      updatedAt: run.createdAt,
    });
  });
  for (const projected of [
    await store.readSnapshot(actor, id),
    await store.readMessagePage(actor, id),
    await store.readControl(actor, id, { taskId: run.taskId, includeActive: false }),
  ]) {
    expect(projected.runs.find(item => item.id === run.id)!.interaction).toEqual(interaction);
    expect(projected.tasks.find(item => item.id === run.taskId)!.question).toEqual(question);
  }
  await expect(
    store.mutateControl(
      actor,
      id,
      state => {
        state.runs.find(item => item.id === run.id)!.interaction = { mode: 'ask' };
      },
      { runId: run.id, includeActive: false },
    ),
  ).rejects.toThrow('capabilities are immutable');
  await store.mutateControl(
    actor,
    id,
    state => {
      const task = state.tasks.find(item => item.id === run.taskId)!;
      delete task.question;
      task.status = 'active';
    },
    { taskId: run.taskId, includeActive: false },
  );
  expect((await store.read(actor, id)).tasks[0]!.question).toBeUndefined();
  const blocker = {
    code: 'revision_conflict' as const,
    needsNewInteraction: true as const,
    documentId: interaction.documentId,
    expectedRevision: 8,
    baselineRevision: 7,
  };
  await store.mutateControl(
    actor,
    id,
    state => {
      const task = state.tasks.find(item => item.id === run.taskId)!;
      task.status = 'blocked';
      task.check = {
        goalRevision: 1,
        boundaryKey: 'verified-conflict',
        status: 'incomplete',
        blocker,
        checkedAt: run.createdAt,
      };
    },
    { taskId: run.taskId, includeActive: false },
  );
  expect((await store.readSnapshot(actor, id)).tasks[0]!.check?.blocker).toEqual(blocker);
});
