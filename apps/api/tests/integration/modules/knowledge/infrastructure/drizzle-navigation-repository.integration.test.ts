import { randomUUID } from 'node:crypto';
import { CURRENT_CONTENT_SCHEMA_VERSION, createEmptyDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId, UserId, WorkspaceId } from '@dontskb/shared';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import { documentNavigation, documents, user, workspaceMembers, workspaces } from '../../../../../src/db/schema';
import { DrizzleNavigationRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-navigation-repository';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
const databaseUrl = requireIntegrationDatabaseUrl();
const client = createDatabaseClient(databaseUrl);
const repository = new DrizzleNavigationRepository(client.db);
afterAll(() => client.close());
async function seedActor(workspaceId = randomUUID() as WorkspaceId): Promise<ActorContext> {
  const now = new Date();
  await client.db
    .insert(workspaces)
    .values({ id: workspaceId, name: 'Navigation', createdAt: now, updatedAt: now })
    .onConflictDoNothing();
  const userId = randomUUID() as UserId;
  await client.db
    .insert(user)
    .values({ id: userId, name: 'Navigation', email: `${userId}@example.test`, createdAt: now, updatedAt: now });
  await client.db.insert(workspaceMembers).values({ workspaceId, userId, createdAt: now });
  return { workspaceId, userId };
}
async function seedDocument(actor: ActorContext) {
  const id = randomUUID() as DocumentId;
  await client.db.insert(documents).values({
    id,
    workspaceId: actor.workspaceId,
    title: id,
    content: createEmptyDocument(randomUUID()),
    contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    revision: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return id;
}
describe('DrizzleNavigationRepository', () => {
  it('isolates accounts/workspaces and excludes trash without changing document revisions', async () => {
    const actor = await seedActor();
    const other = await seedActor(actor.workspaceId);
    const foreign = await seedActor();
    const id = await seedDocument(actor);
    const [before] = await client.db.select().from(documents).where(eq(documents.id, id));
    expect(await repository.update(actor, id, { favorite: true })).toBe(true);
    expect(await repository.update(actor, id, { visited: true })).toBe(true);
    expect((await repository.list(actor)).favorites.map(item => item.documentId)).toEqual([id]);
    expect(await repository.list(other)).toEqual({ favorites: [], recent: [] });
    expect(await repository.update(foreign, id, { favorite: true })).toBe(false);
    expect(await repository.list(foreign)).toEqual({ favorites: [], recent: [] });
    expect((await client.db.select().from(documents).where(eq(documents.id, id)))[0]).toEqual(before);
    await client.db
      .update(documents)
      .set({ status: 'trashed', trashedAt: new Date(), trashBatchId: randomUUID() })
      .where(eq(documents.id, id));
    expect(await repository.list(actor)).toEqual({ favorites: [], recent: [] });
    expect(await repository.update(actor, id, { visited: true })).toBe(false);
  });
  it('returns the latest twenty distinct pages and preserves favorites while revisiting', async () => {
    const actor = await seedActor();
    const ids: DocumentId[] = [];
    for (let index = 0; index < 22; index++) {
      const id = await seedDocument(actor);
      ids.push(id);
      await repository.update(actor, id, { favorite: index === 0, visited: true });
      await client.db
        .update(documentNavigation)
        .set({ visitedAt: new Date(1000 * index) })
        .where(eq(documentNavigation.documentId, id));
    }
    expect((await repository.list(actor)).recent.map(item => item.documentId)).toEqual(ids.slice(2).reverse());
    const first = ids[0]!;
    await repository.update(actor, first, { visited: true });
    const result = await repository.list(actor);
    expect(result.recent).toHaveLength(20);
    expect(result.recent[0]?.documentId).toBe(first);
    expect(result.favorites.map(item => item.documentId)).toEqual([first]);
    await repository.update(actor, first, { favorite: false });
    expect((await repository.list(actor)).favorites).toEqual([]);
    expect((await repository.list(actor)).recent[0]?.documentId).toBe(first);
  });
});
