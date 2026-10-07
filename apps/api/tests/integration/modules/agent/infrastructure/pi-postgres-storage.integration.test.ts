import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { ActorContext } from '@dontskb/shared';
import { TODO_CONTEXT } from '@earendil-works/chord/context';
import { type ConversationId, type DocumentId, type EntryId, ROOT_CONVERSATION_ID } from '@earendil-works/pi-durable';
import { registerStorageConformance } from '@earendil-works/pi-durable/testing';
import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import { agentPiDurableCommits, agentPiDurableSessions, agentRuns } from '../../../../../src/db/schema';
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

registerStorageConformance({ describe, it, expect }, 'PostgreSQL Pi durable Storage contract', async use => {
  const { id, owner } = await conversation();
  const storage = await PiPostgresStorage.open(client.db, id, owner, async () => {});
  try {
    await use(storage);
  } finally {
    await storage.close(TODO_CONTEXT);
  }
});

it('restores committed entries and never reuses an allocated ID after reopening', async () => {
  const { id, owner } = await conversation();
  const storage = await PiPostgresStorage.open(client.db, id, owner, async () => {});
  const entryId = await storage.mintId<EntryId>();
  const seq = await storage.commit(
    [
      { type: 'conversation', value: { id: ROOT_CONVERSATION_ID } },
      {
        type: 'entry',
        value: { id: entryId, conversationId: ROOT_CONVERSATION_ID, kind: 'note', data: { text: 'durable' } },
      },
    ],
    TODO_CONTEXT,
  );
  const unusedId = await storage.mintId<EntryId>();
  await storage.close(TODO_CONTEXT);
  const restored = await PiPostgresStorage.open(client.db, id, owner, async () => {});
  expect(await restored.entry(ROOT_CONVERSATION_ID, entryId, TODO_CONTEXT)).toMatchObject({
    commitSeq: seq,
    entry: { data: { text: 'durable' } },
  });
  expect(await restored.mintId()).toBeGreaterThan(unusedId);
  const nextSeq = await restored.commit(
    [
      {
        type: 'entry',
        value: { id: await restored.mintId<EntryId>(), conversationId: ROOT_CONVERSATION_ID, kind: 'next' },
      },
    ],
    TODO_CONTEXT,
  );
  expect(nextSeq).toBe(2);
  await restored.close(TODO_CONTEXT);
});

it('rejects writes and ID allocation after the host loses ownership', async () => {
  const { id, owner } = await conversation();
  const storage = await PiPostgresStorage.open(client.db, id, owner, async () => {});
  await client.db
    .update(agentRuns)
    .set({ fencingToken: owner.fencingToken + 1 })
    .where(eq(agentRuns.id, owner.runId));
  await expect(storage.mintId()).rejects.toThrow('lost ownership');
  await expect(
    storage.commit([{ type: 'conversation', value: { id: ROOT_CONVERSATION_ID } }], TODO_CONTEXT),
  ).rejects.toThrow('lost ownership');
  expect(
    await client.db.select().from(agentPiDurableCommits).where(eq(agentPiDurableCommits.conversationId, id)),
  ).toEqual([]);
  await storage.close(TODO_CONTEXT);
});

it('rejects a stale projection instead of overwriting another storage instance commit', async () => {
  const { id, owner } = await conversation();
  const first = await PiPostgresStorage.open(client.db, id, owner, async () => {});
  const stale = await PiPostgresStorage.open(client.db, id, owner, async () => {});
  await first.commit([{ type: 'conversation', value: { id: ROOT_CONVERSATION_ID } }], TODO_CONTEXT);
  await expect(
    stale.commit([{ type: 'conversation', value: { id: ROOT_CONVERSATION_ID } }], TODO_CONTEXT),
  ).rejects.toThrow('stale');
  await expect(stale.conversation(ROOT_CONVERSATION_ID, TODO_CONTEXT)).rejects.toThrow('must be reopened');
  await expect(
    stale.scanEntries({ conversationId: ROOT_CONVERSATION_ID }, 10, undefined, TODO_CONTEXT),
  ).rejects.toThrow('must be reopened');
  const rows = await client.db.select().from(agentPiDurableCommits).where(eq(agentPiDurableCommits.conversationId, id));
  expect(rows).toHaveLength(1);
  await first.close(TODO_CONTEXT);
  await stale.close(TODO_CONTEXT);
});

it('refuses to restore a journal whose last sequence differs from its metadata', async () => {
  const { id, owner } = await conversation();
  const storage = await PiPostgresStorage.open(client.db, id, owner, async () => {});
  await storage.close(TODO_CONTEXT);
  await client.db
    .update(agentPiDurableSessions)
    .set({ lastCommitSeq: 1 })
    .where(eq(agentPiDurableSessions.conversationId, id));
  await expect(PiPostgresStorage.open(client.db, id, owner, async () => {})).rejects.toThrow('does not match metadata');
});

it('the upgrade interrupts old running and queued work while preserving confirmation and materials', async () => {
  const migration = readFileSync(
    new URL('../../../../../src/db/migrations/0020_pi_durable_storage.sql', import.meta.url),
    'utf8',
  );
  const settlement = migration.slice(0, migration.indexOf('CREATE TABLE'));
  await client.db.transaction(async tx => {
    // Temporary tables shadow only this connection's tables. The exact upgrade
    // statements can run without settling any other integration test's work.
    await tx.execute(
      sql.raw(`
      CREATE TEMP TABLE agent_runs (id integer, status text, error_code text, fencing_token integer, lease_expires_at timestamptz) ON COMMIT DROP;
      CREATE TEMP TABLE agent_tasks (run_id integer, status text, updated_at timestamptz, materials jsonb) ON COMMIT DROP;
      INSERT INTO agent_runs VALUES (1, 'running', NULL, 3, now() + interval '1 hour'), (2, 'queued', NULL, 3, now() + interval '1 hour'), (3, 'waiting_confirmation', NULL, 3, now() + interval '1 hour'), (4, 'completed', NULL, 3, now() + interval '1 hour');
      INSERT INTO agent_tasks VALUES (1, 'active', now(), '{"note":"keep"}'), (2, 'active', now(), '{"note":"keep"}'), (3, 'waiting_confirmation', now(), '{"note":"keep"}'), (4, 'completed', now(), '{"note":"keep"}');
    `),
    );
    await tx.execute(sql.raw(settlement));
    const runs = await tx.execute(
      sql.raw(
        'SELECT id, status, error_code, fencing_token, lease_expires_at <= now() AS expired FROM agent_runs ORDER BY id',
      ),
    );
    expect(runs.rows).toEqual([
      { id: 1, status: 'interrupted', error_code: 'worker_interrupted', fencing_token: 4, expired: true },
      { id: 2, status: 'interrupted', error_code: 'worker_interrupted', fencing_token: 4, expired: true },
      { id: 3, status: 'waiting_confirmation', error_code: null, fencing_token: 3, expired: false },
      { id: 4, status: 'completed', error_code: null, fencing_token: 3, expired: false },
    ]);
    const tasks = await tx.execute(sql.raw('SELECT run_id, status, materials FROM agent_tasks ORDER BY run_id'));
    expect(tasks.rows).toEqual([
      { run_id: 1, status: 'blocked', materials: { note: 'keep' } },
      { run_id: 2, status: 'blocked', materials: { note: 'keep' } },
      { run_id: 3, status: 'waiting_confirmation', materials: { note: 'keep' } },
      { run_id: 4, status: 'completed', materials: { note: 'keep' } },
    ]);
  });
});

it('persists document copies as detached bases that survive reopening and later source changes', async () => {
  const { id, owner } = await conversation();
  const storage = await PiPostgresStorage.open(client.db, id, owner, async () => {});
  const childId = await storage.mintId<ConversationId>();
  const sourceId = await storage.mintId<DocumentId>();
  const copyId = await storage.mintId<DocumentId>();
  await storage.commit(
    [
      { type: 'conversation', value: { id: ROOT_CONVERSATION_ID } },
      { type: 'conversation', value: { id: childId } },
      {
        type: 'document.create',
        record: {
          id: sourceId,
          kind: 'copy',
          scope: { kind: 'conversation', conversationId: ROOT_CONVERSATION_ID },
          history: 'rewindable',
          fork: 'asOf',
        },
        content: { kind: 'base', version: 1, value: { count: 1 } },
      },
    ],
    TODO_CONTEXT,
  );
  await storage.commit(
    [
      {
        type: 'document.copy',
        record: {
          id: copyId,
          kind: 'copy',
          scope: { kind: 'conversation', conversationId: childId },
          history: 'rewindable',
          fork: 'asOf',
        },
        source: { id: sourceId, at: 'current' },
      },
    ],
    TODO_CONTEXT,
  );
  await storage.commit(
    [{ type: 'document.change', id: sourceId, content: { kind: 'delta', version: 1, ops: [['s', ['count'], 2]] } }],
    TODO_CONTEXT,
  );
  await storage.close(TODO_CONTEXT);
  const restored = await PiPostgresStorage.open(client.db, id, owner, async () => {});
  expect(await restored.document(sourceId, 'current', TODO_CONTEXT)).toMatchObject({ value: { count: 2 } });
  expect(await restored.document(copyId, 'current', TODO_CONTEXT)).toMatchObject({ value: { count: 1 } });
  await restored.close(TODO_CONTEXT);
});

it('observes journal replay with only bounded numeric fields', async () => {
  const { id, owner } = await conversation();
  const storage = await PiPostgresStorage.open(client.db, id, owner, async () => {});
  await storage.commit([{ type: 'conversation', value: { id: ROOT_CONVERSATION_ID } }], TODO_CONTEXT);
  await storage.close(TODO_CONTEXT);
  const observations: unknown[] = [];
  const restored = await PiPostgresStorage.open(
    client.db,
    id,
    owner,
    async () => {},
    value => observations.push(value),
  );
  expect(observations).toEqual([{ commits: 1, bytes: expect.any(Number), durationMs: expect.any(Number) }]);
  expect((observations[0] as { bytes: number }).bytes).toBeGreaterThan(0);
  await restored.close(TODO_CONTEXT);
});
