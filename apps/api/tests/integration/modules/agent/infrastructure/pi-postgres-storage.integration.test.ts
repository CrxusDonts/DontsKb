import { randomUUID } from 'node:crypto';
import type { ActorContext } from '@dontskb/shared';
import {
  appendList,
  deleteList,
  insertEntry,
  list,
  setValue,
  TODO_CONTEXT,
  value,
} from '@earendil-works/pi-agent-core';
import { afterAll, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDatabaseClient } from '../../../../../src/db/client';
import { agentRuns } from '../../../../../src/db/schema';
import { DrizzleAgentStore } from '../../../../../src/modules/agent/infrastructure/drizzle-agent-store';
import { PiPostgresStorage } from '../../../../../src/modules/agent/infrastructure/pi-postgres-storage';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

const client = createDatabaseClient(requireIntegrationDatabaseUrl());
const conversations = new DrizzleAgentStore(client.db);
afterAll(() => client.close());

async function conversation() {
  const actor = { userId: randomUUID(), workspaceId: randomUUID() } as ActorContext;
  await seedWorkspaceOwner(client.db, {
    userId: actor.userId,
    workspaceId: actor.workspaceId,
    userName: 'Pi storage test',
    workspaceName: 'Pi storage',
    now: new Date(),
    member: true,
  });
  const id = randomUUID();
  await conversations.create(actor, id, 'Harness conversation');
  const owner = { runId: randomUUID(), leaseOwner: 'pi-storage-test', fencingToken: 1 };
  await conversations.mutateControl(actor, id, state => {
    state.runs.push({
      id: owner.runId,
      taskId: owner.runId,
      conversationId: id,
      clientOperationId: randomUUID(),
      sessionId: randomUUID(),
      status: 'running',
      modelId: 'test',
      networkEnabled: false,
      traceId: 'a'.repeat(32),
      createdAt: new Date().toISOString(),
      leaseOwner: owner.leaseOwner,
      leaseExpiresAt: new Date(Date.now() + 60_000).toISOString(),
      fencingToken: owner.fencingToken,
    });
  });
  return { id, owner };
}

it('persists one atomic Pi commit and restores its sequence and values', async () => {
  const { id, owner } = await conversation();
  const storage = await PiPostgresStorage.open(client.db, id, owner, async () => {});
  const result = await storage.commit(
    [
      insertEntry({ id: 'entry-1', parentId: null, type: 'custom', customType: 'evidence', data: { revision: 1 } }),
      setValue(value<{ status: string }>('task', 'current'), { status: 'active' }),
    ],
    TODO_CONTEXT,
  );
  expect(result.seqs).toEqual([1, 2]);
  await storage.close(TODO_CONTEXT);

  const restored = await PiPostgresStorage.open(client.db, id, owner, async () => {});
  const entries = await restored.getEntries(['entry-1'], TODO_CONTEXT);
  expect(entries.get('entry-1')).toMatchObject({ seq: 1 });
  expect(await restored.getValue(value('task', 'current'), TODO_CONTEXT)).toMatchObject({
    seq: 2,
    value: { status: 'active' },
  });
});

it('rejects every commit after the host loses ownership', async () => {
  const { id, owner } = await conversation();
  const storage = await PiPostgresStorage.open(client.db, id, owner, async () => {});
  await client.db
    .update(agentRuns)
    .set({ fencingToken: owner.fencingToken + 1 })
    .where(eq(agentRuns.id, owner.runId));
  await expect(
    storage.commit(
      [insertEntry({ id: 'entry-1', parentId: null, type: 'custom', customType: 'evidence' })],
      TODO_CONTEXT,
    ),
  ).rejects.toThrow('lost ownership');
});

it('stops at the nearest compaction in requested branch order', async () => {
  const { id, owner } = await conversation();
  const storage = await PiPostgresStorage.open(client.db, id, owner, async () => {});
  const message = (entryId: string, parentId: string | null, text: string) =>
    insertEntry({
      id: entryId,
      parentId,
      type: 'message',
      message: { role: 'user' as const, content: text, timestamp: 1 },
    });
  const compaction = (entryId: string, parentId: string) =>
    insertEntry({
      id: entryId,
      parentId,
      type: 'compaction',
      summary: entryId,
      retainedTail: [],
      tokensBefore: 10,
      fromHook: false,
    });
  await storage.commit(
    [
      message('m1', null, 'one'),
      compaction('c1', 'm1'),
      message('m2', 'c1', 'two'),
      compaction('c2', 'm2'),
      message('m3', 'c2', 'three'),
    ],
    TODO_CONTEXT,
  );
  expect(
    (await storage.scanBranch({ start: 'm3', order: 'newestFirst', stopAtType: 'compaction' }, TODO_CONTEXT)).map(
      row => row.id,
    ),
  ).toEqual(['m3', 'c2']);
  expect(
    (await storage.scanBranch({ start: 'm3', order: 'oldestFirst', stopAtType: 'compaction' }, TODO_CONTEXT)).map(
      row => row.id,
    ),
  ).toEqual(['m1', 'c1']);
  expect(
    (
      await storage.scanBranchStructure({ start: 'm3', order: 'newestFirst', stopAtType: 'compaction' }, TODO_CONTEXT)
    ).map(row => row.id),
  ).toEqual(['m3', 'c2']);
});

it('rolls back a mixed commit on duplicate identity and physically deletes list payloads', async () => {
  const { id, owner } = await conversation();
  const storage = await PiPostgresStorage.open(client.db, id, owner, async () => {});
  await expect(
    storage.commit(
      [
        insertEntry({ id: 'duplicate', parentId: null, type: 'custom', customType: 'test' }),
        insertEntry({ id: 'duplicate', parentId: null, type: 'custom', customType: 'test' }),
      ],
      TODO_CONTEXT,
    ),
  ).rejects.toThrow();
  expect((await storage.getEntries(['duplicate'], TODO_CONTEXT)).size).toBe(0);
  const address = list<{ secret: string }>('test', 'private');
  await storage.commit([appendList(address, { secret: 'gone' })], TODO_CONTEXT);
  expect(await storage.readList(address, undefined, TODO_CONTEXT)).toHaveLength(1);
  await storage.commit([deleteList(address)], TODO_CONTEXT);
  expect(await storage.readList(address, undefined, TODO_CONTEXT)).toEqual([]);
});
