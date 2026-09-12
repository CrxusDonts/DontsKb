import { randomUUID } from 'node:crypto';
import { createEmptyDocument } from '@dontskb/editor';
import type { ActorContext } from '@dontskb/shared';
import { eq } from 'drizzle-orm';
import { afterAll, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import { documents, user, workspaces, agentOperations } from '../../../../../src/db/schema';
import { DrizzleAgentPageOperations } from '../../../../../src/modules/agent/infrastructure/drizzle-agent-page-operations';
import { IdempotencyConflictError } from '../../../../../src/modules/knowledge/application/document-changes-errors';
if (!process.env.TEST_DATABASE_URL) throw new Error('Explicit dedicated TEST_DATABASE_URL required');
const client = createDatabaseClient(process.env.TEST_DATABASE_URL);
afterAll(() => client.close());
it('rolls back page previews and commits create/trash/restore receipts exactly once', async () => {
  const actor = { userId: randomUUID(), workspaceId: randomUUID() } as ActorContext;
  const now = new Date();
  const id = randomUUID();
  await client.db.insert(user).values({
    id: actor.userId,
    name: 'Agent transaction test',
    email: `${actor.userId}@example.test`,
    createdAt: now,
    updatedAt: now,
  });
  await client.db
    .insert(workspaces)
    .values({ id: actor.workspaceId, name: 'Agent transactions', createdAt: now, updatedAt: now });
  const service = new DrizzleAgentPageOperations(client.db);
  const create = {
    action: 'create' as const,
    documentId: id,
    title: 'Created once',
    parentId: null,
    content: createEmptyDocument('start'),
  };
  await service.preview(actor, create);
  expect(await client.db.select().from(documents).where(eq(documents.id, id))).toHaveLength(0);
  const key = randomUUID();
  await service.apply(actor, key, create);
  expect(await service.apply(actor, key, create)).toMatchObject({ replayed: true, resultingRevision: 1 });
  await expect(service.apply(actor, key, { ...create, title: 'Altered' })).rejects.toBeInstanceOf(
    IdempotencyConflictError,
  );
  const trash = { action: 'trash' as const, documentId: id, baseRevision: 1 };
  await service.preview(actor, trash);
  expect((await client.db.select().from(documents).where(eq(documents.id, id)))[0]?.status).toBe('active');
  const trashKey = randomUUID();
  await service.apply(actor, trashKey, trash);
  await service.apply(actor, trashKey, trash);
  const restore = { action: 'restore' as const, documentId: id, baseRevision: 2 };
  const restoreKey = randomUUID();
  await service.apply(actor, restoreKey, restore);
  await service.apply(actor, restoreKey, restore);
  expect((await client.db.select().from(documents).where(eq(documents.id, id)))[0]).toMatchObject({
    status: 'active',
    revision: 3,
  });
  expect(
    await client.db.select().from(agentOperations).where(eq(agentOperations.workspaceId, actor.workspaceId)),
  ).toHaveLength(3);
});
