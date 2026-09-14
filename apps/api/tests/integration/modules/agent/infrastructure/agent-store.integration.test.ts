import { randomUUID } from 'node:crypto';
import type { ActorContext } from '@dontskb/shared';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import {
  assets,
  agentAssetReferences,
  agentCheckpointEntries,
  agentCheckpoints,
  agentConversations,
  agentMessages,
  agentMessageContexts,
  agentOperations,
  agentProposals,
  agentRuns,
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
  expect((await store.read(actor, id)).checkpoints).toEqual({});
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
    await expect(store.saveCheckpoint(actor, id, stale, [])).rejects.toThrow('lease');
  }
  await client.db
    .update(agentRuns)
    .set({ leaseExpiresAt: new Date(0) })
    .where(eq(agentRuns.id, run.id));
  await expect(store.renewLease(actor, id, run)).rejects.toThrow('lease');
});
it('appends checkpoint suffixes, reuses branches and compares JSON independent of key order', async () => {
  const { actor, id, run } = await fixture();
  const first = { role: 'user', content: 'one' };
  const second = { role: 'assistant', content: 'two' };
  const entries = () =>
    client.db.select().from(agentCheckpointEntries).where(eq(agentCheckpointEntries.conversationId, id));
  await store.saveCheckpoint(actor, id, run, [first, second]);
  expect(await entries()).toHaveLength(2);
  await store.saveCheckpoint(actor, id, run, [
    { content: 'one', role: 'user' },
    { content: 'two', role: 'assistant' },
  ]);
  expect(await entries()).toHaveLength(2);
  const next = makeRun(id);
  await appendRun(actor, id, next);
  expect(await store.loadCheckpoint(actor, id, next.id)).toEqual([first, second]);
  await store.saveCheckpoint(actor, id, next, [first, second, { role: 'user', content: 'three' }]);
  expect(await entries()).toHaveLength(3);
  await store.saveCheckpoint(actor, id, next, [first, { role: 'assistant', content: 'branch' }]);
  expect(await entries()).toHaveLength(4);
  await store.saveCheckpoint(actor, id, next, [first, second]);
  expect(await entries()).toHaveLength(4);
  expect(await store.loadCheckpoint(actor, id, next.id)).toEqual([first, second]);
  expect((await store.read(actor, id)).checkpoints).toEqual({});
  await expect(store.saveCheckpoint(actor, id, next, ['x'.repeat(1_000_001)])).rejects.toThrow('checkpoint_too_large');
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
  await store.saveCheckpoint(actor, id, run, [{ text: 'durable' }, { text: 'child' }]);
  const resumed = { ...makeRun(id), resumedFrom: run.id };
  await appendRun(actor, id, resumed);
  await store.saveCheckpoint(actor, id, resumed, [{ text: 'durable' }, { text: 'branch' }, { text: 'leaf' }]);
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
  for (const table of [agentRuns, agentMessages, agentMessageContexts, agentCheckpointEntries, agentCheckpoints]) {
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
  expect((await store.readControl(actor, id)).artifacts).toEqual([
    expect.objectContaining({ id: artifactId, revision: 1, size: 3 }),
    expect.objectContaining({ id: artifactId, revision: 2, size: 3 }),
  ]);
  expect((await store.readControl(actor, id)).artifacts.every(item => item.content === undefined)).toBe(true);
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
