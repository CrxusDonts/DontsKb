import { randomUUID } from 'node:crypto';
import type { ActorContext } from '@dontskb/shared';
import { expect, it, vi } from 'vitest';
import type { DatabaseClient } from '../../../../../src/db/client';
import {
  agentConversations,
  agentMessages,
  agentMessageContexts,
  agentRuns,
  agentRunSteps,
  assets,
} from '../../../../../src/db/schema';
import type { AgentState } from '../../../../../src/modules/agent/domain/agent-state';
import { runValues } from '../../../../../src/modules/agent/infrastructure/agent-relational-state';
import { DrizzleAgentStore } from '../../../../../src/modules/agent/infrastructure/drizzle-agent-store';

function fixture() {
  const actor = { userId: randomUUID(), workspaceId: randomUUID() } as ActorContext;
  const now = new Date();
  const id = randomUUID();
  const state: AgentState = {
    schemaVersion: 1,
    conversation: { id, title: 'History', archived: false, createdAt: now.toISOString(), updatedAt: now.toISOString() },
    messages: [],
    runs: [],
    proposals: [],
    tasks: [],
    artifacts: [],
    sequence: 0,
    checkpoints: {},
  };
  const row = {
    ...state.conversation,
    createdAt: now,
    updatedAt: now,
    sequence: 0,
    messageSequence: 0,
    runSequence: 0,
  };
  const execute = vi.fn().mockResolvedValue(undefined);
  const write = vi.fn().mockResolvedValue(undefined);
  const remove = vi.fn().mockResolvedValue(undefined);
  const insert = vi.fn().mockResolvedValue(undefined);
  const tables: unknown[] = [];
  const select = vi.fn((_fields?: unknown) => ({
    from: (table: unknown) => {
      tables.push(table);
      const values =
        table === agentConversations
          ? [row]
          : table === assets
            ? [{ id: 'asset-id' }]
            : table === agentRuns
              ? state.runs.map((run, sequence) => ({ ...runValues(run), sequence }))
              : [];
      const query = {
        where: (_condition: unknown) => query,
        for: (_lock: string) => Promise.resolve(values),
        orderBy: (..._order: unknown[]) => query,
        limit: (_limit: number) => Promise.resolve(values),
        then: (resolve: (rows: typeof values) => unknown) => Promise.resolve(values).then(resolve),
      };
      return query;
    },
  }));
  const tx = {
    select,
    execute,
    update: () => ({ set: (value: unknown) => ({ where: () => write(value) }) }),
    delete: () => ({ where: () => remove() }),
    insert: () => ({ values: (value: unknown) => insert(value) }),
  };
  const db = {
    ...tx,
    transaction: async (operation: (tx: unknown) => unknown) => operation(tx),
  } as unknown as DatabaseClient;
  return { actor, id, state, store: new DrizzleAgentStore(db), execute, write, remove, insert, select, tables };
}
it('persists stream events and lease-only state changes without the document workspace lock or rebuilding references', async () => {
  const f = fixture();
  await f.store.mutate(f.actor, f.id, (_state, emit) => emit('text_delta', null, { text: 'Hello' }));
  f.state.runs.push({
    id: 'run',
    taskId: randomUUID(),
    conversationId: f.id,
    clientOperationId: 'operation',
    sessionId: 'session',
    status: 'running',
    modelId: 'model',
    networkEnabled: false,
    traceId: 'trace',
    createdAt: new Date().toISOString(),
    leaseOwner: 'worker',
    leaseExpiresAt: new Date().toISOString(),
    fencingToken: 1,
  });
  await f.store.mutate(f.actor, f.id, state => {
    state.runs[0]!.leaseExpiresAt = new Date(Date.now() + 30000).toISOString();
  });
  expect(f.write).toHaveBeenCalledTimes(2);
  expect(f.insert).toHaveBeenCalledTimes(1);
  expect(f.execute).not.toHaveBeenCalled();
  expect(f.remove).not.toHaveBeenCalled();
});
it('synchronizes newly attached resources while holding the workspace lock', async () => {
  const f = fixture();
  await f.store.mutate(f.actor, f.id, state => {
    state.messages.push({
      id: randomUUID(),
      runId: randomUUID(),
      role: 'user',
      text: 'image',
      contexts: [{ kind: 'asset', assetId: 'asset-id' }],
      createdAt: new Date().toISOString(),
    });
  });
  expect(f.execute).toHaveBeenCalledTimes(1);
  expect(f.remove).not.toHaveBeenCalled();
  expect(f.insert).toHaveBeenCalledWith([
    { conversationId: f.id, workspaceId: f.actor.workspaceId, assetId: 'asset-id' },
  ]);
});
it('lists conversation metadata without retrieving persisted checkpoint payloads', async () => {
  const f = fixture();
  const result = await f.store.list(f.actor, '', false);
  expect(result.items).toEqual([f.state.conversation]);
  const fields = f.select.mock.calls[0]?.[0];
  expect(fields).toBeDefined();
  expect(fields).not.toHaveProperty('state');
});
it('polls event cursors without retrieving the conversation history', async () => {
  const f = fixture();
  expect(await f.store.events(f.actor, f.id, 0)).toEqual([]);
  const fields = f.select.mock.calls[0]?.[0];
  expect(fields).toBeDefined();
  expect(fields).not.toHaveProperty('state');
});

it('reads and mutates control state without querying messages or frozen contexts', async () => {
  const f = fixture();
  await f.store.readControl(f.actor, f.id);
  await f.store.mutateControl(f.actor, f.id, (state, emit) => {
    state.conversation.title = 'Renamed';
    emit('snapshot_changed', null);
  });
  expect(f.tables).not.toContain(agentMessages);
  expect(f.tables).not.toContain(agentMessageContexts);
});

it('never loads historical timelines while projecting or mutating runtime control', async () => {
  const f = fixture();
  await f.store.readControl(f.actor, f.id);
  await f.store.mutateControl(f.actor, f.id, () => undefined);
  expect(f.tables).not.toContain(agentRunSteps);
});

it('reads receipt summaries without loading historical proposal previews or runtime history', async () => {
  const f = fixture();
  expect(await f.store.readProposalReceipts(f.actor, f.id)).toEqual([]);
  expect(f.select.mock.calls.at(-1)?.[0]).toEqual(
    expect.objectContaining({ receipt: expect.anything(), status: expect.anything() }),
  );
  expect(f.select.mock.calls.at(-1)?.[0]).not.toHaveProperty('preview');
  expect(f.select.mock.calls.at(-1)?.[0]).not.toHaveProperty('request');
  expect(f.tables).not.toContain(agentRuns);
  expect(f.tables).not.toContain(agentRunSteps);
  expect(f.tables).not.toContain(agentMessages);
});
