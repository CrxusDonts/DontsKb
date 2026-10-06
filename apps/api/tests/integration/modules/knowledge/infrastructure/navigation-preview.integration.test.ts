import { randomUUID } from 'node:crypto';
import { CURRENT_CONTENT_SCHEMA_VERSION, createEmptyDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import { documentSearch, documents, user, workspaces } from '../../../../../src/db/schema';
import { DrizzleDocumentRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-repository';
import { DrizzleNavigationRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-navigation-repository';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

const client = createDatabaseClient(requireIntegrationDatabaseUrl());
let actor: ActorContext;
let foreign: ActorContext;
beforeAll(async () => {
  actor = await seedWorkspaceOwner(client.db, { member: true });
  foreign = await seedWorkspaceOwner(client.db, { member: true });
});
afterAll(async () => {
  for (const owner of [actor, foreign]) {
    if (!owner) continue;
    await client.db.delete(documents).where(eq(documents.workspaceId, owner.workspaceId));
    await client.db.delete(workspaces).where(eq(workspaces.id, owner.workspaceId));
    await client.db.delete(user).where(eq(user.id, owner.userId));
  }
  await client.close();
});
it('returns bounded cold-cache previews for tree, recent and favorites, keeping title/order and workspace scope', async () => {
  const ids: DocumentId[] = [];
  for (const [title, body, projectionWorkspace] of [
    ['未命名页面', '第一句。' + '海'.repeat(600), actor.workspaceId],
    ['命名页面', '不应作为显示标题', actor.workspaceId],
    ['未命名页面', '其他工作区投影不可泄露', foreign.workspaceId],
  ] as const) {
    const id = randomUUID() as DocumentId;
    ids.push(id);
    await client.db.insert(documents).values({
      id,
      workspaceId: actor.workspaceId,
      title,
      content: createEmptyDocument(randomUUID()),
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
      revision: 1,
      sortOrder: 'a0',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await client.db
      .insert(documentSearch)
      .values({ documentId: id, workspaceId: projectionWorkspace, title, bodyText: body, updatedAt: new Date() });
  }
  const tree = await new DrizzleDocumentRepository(client.db).listTree(actor.workspaceId);
  expect(tree.find(item => item.id === ids[0])).toMatchObject({
    title: '未命名页面',
    previewText: '第一句。' + '海'.repeat(508),
    sortOrder: 'a0',
  });
  expect(tree.find(item => item.id === ids[1])?.previewText).toBe('');
  expect(tree.find(item => item.id === ids[2])?.previewText).toBe('');
  expect(tree[0]).not.toHaveProperty('content');
  const navigation = new DrizzleNavigationRepository(client.db);
  await navigation.update(actor, ids[0]!, { favorite: true, visited: true });
  const result = await navigation.list(actor);
  expect(result.recent[0]?.previewText).toHaveLength(512);
  expect(result.favorites[0]?.previewText).toBe(result.recent[0]?.previewText);
  expect(await navigation.list(foreign)).toEqual({ favorites: [], recent: [] });
});
