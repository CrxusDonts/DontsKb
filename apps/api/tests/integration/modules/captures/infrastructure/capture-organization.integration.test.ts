import { randomUUID } from 'node:crypto';
import { CURRENT_CONTENT_SCHEMA_VERSION, createEmptyDocument } from '@dontskb/editor';
import type { ActorContext } from '@dontskb/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import { captures, documents, user, workspaces } from '../../../../../src/db/schema';
import { CaptureService } from '../../../../../src/modules/captures/application/capture-service';
import { DrizzleCaptureDocumentWriter } from '../../../../../src/modules/captures/infrastructure/drizzle-capture-document-writer';
import { DrizzleCaptureRepository } from '../../../../../src/modules/captures/infrastructure/drizzle-capture-repository';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

const client = createDatabaseClient(requireIntegrationDatabaseUrl());
const service = new CaptureService(new DrizzleCaptureRepository(client.db));
const writer = new DrizzleCaptureDocumentWriter(client.db);
let actor: ActorContext;
let other: ActorContext;
beforeAll(async () => {
  actor = await seedWorkspaceOwner(client.db, { member: true });
  other = await seedWorkspaceOwner(client.db, { member: true });
});
afterAll(async () => {
  for (const owner of [actor, other]) {
    if (!owner) continue;
    await client.db.delete(captures).where(eq(captures.workspaceId, owner.workspaceId));
    await client.db.delete(documents).where(eq(documents.workspaceId, owner.workspaceId));
    await client.db.delete(workspaces).where(eq(workspaces.id, owner.workspaceId));
    await client.db.delete(user).where(eq(user.id, owner.userId));
  }
  await client.close();
});
async function capture(text: string, owner = actor) {
  return (await service.create(owner, { clientOperationId: randomUUID(), rawText: text, source: 'web' })).captureId;
}
it('filters all matching owned cards before cursor pagination, including relations only to trash', async () => {
  const term = randomUUID();
  const pageId = randomUUID();
  await client.db.insert(documents).values({
    id: pageId,
    workspaceId: actor.workspaceId,
    title: 'Existing',
    content: createEmptyDocument(randomUUID()),
    contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    revision: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const todos = [await capture(term), await capture(term)];
  const linked: string[] = [];
  for (let i = 0; i < 22; i++) {
    const id = await capture(term);
    linked.push(id);
    await writer.link(actor, id, [pageId]);
  }
  await capture(term, other);
  const first = await service.list(actor, { query: term, unorganized: true, limit: 1 });
  expect(first.items).toHaveLength(1);
  expect(todos).toContain(first.items[0]!.id);
  expect(first.items[0]?.organization).toEqual({
    linkedDocumentCount: 0,
    generatedDocumentCount: 0,
    trashedDocumentCount: 0,
  });
  expect(first.nextCursor).not.toBeNull();
  const next = await service.list(actor, { query: term, unorganized: true, limit: 1, cursor: first.nextCursor! });
  expect(next.items).toHaveLength(1);
  expect(next.items[0]!.id).not.toBe(first.items[0]!.id);
  expect(next.nextCursor).toBeNull();
  await expect(service.list(actor, { query: term, cursor: first.nextCursor! })).rejects.toThrow();
  const all = await service.list(actor, { query: term, limit: 50 });
  expect(all.items.find(item => item.id === linked[0])?.organization).toEqual({
    linkedDocumentCount: 1,
    generatedDocumentCount: 0,
    trashedDocumentCount: 0,
  });
  await client.db
    .update(documents)
    .set({ status: 'trashed', trashedAt: new Date(), trashBatchId: randomUUID() })
    .where(eq(documents.id, pageId));
  const trashedLink = await service.list(actor, { query: term, unorganized: true, limit: 50 });
  expect(trashedLink.items).toHaveLength(24);
  expect(trashedLink.items.find(item => item.id === linked[0])?.organization).toEqual({
    linkedDocumentCount: 0,
    generatedDocumentCount: 0,
    trashedDocumentCount: 1,
  });
  await service.trash(actor, todos[0]!, 1);
  expect((await service.list(actor, { query: term, unorganized: true, limit: 50 })).items).toHaveLength(23);
  expect(
    (await service.list(actor, { query: term, unorganized: true, trashed: true })).items.map(item => item.id),
  ).toEqual([todos[0]]);
});
it('counts generated pages only while linked and active, from the persisted successful receipt', async () => {
  const term = randomUUID();
  const id = await capture(term);
  const preview = await writer.preview(actor, id, { baseRevision: 1, parentId: null });
  const receipt = await writer.createDocumentFromCapture(actor, id, {
    baseRevision: preview.captureRevision,
    title: preview.title,
    markdown: preview.markdown,
    parentId: preview.parentId,
    digest: preview.digest,
    clientOperationId: preview.clientOperationId,
  });
  const summary = async () => (await service.list(actor, { query: term })).items[0]?.organization;
  expect(await summary()).toEqual({ linkedDocumentCount: 1, generatedDocumentCount: 1, trashedDocumentCount: 0 });
  expect((await service.get(actor, id)).organization).toEqual(await summary());
  await writer.unlink(actor, id, receipt.documentId);
  expect(await summary()).toEqual({ linkedDocumentCount: 0, generatedDocumentCount: 0, trashedDocumentCount: 0 });
  await writer.link(actor, id, [receipt.documentId]);
  expect((await summary())?.generatedDocumentCount).toBe(1);
  await client.db
    .update(documents)
    .set({ status: 'trashed', trashedAt: new Date(), trashBatchId: randomUUID() })
    .where(eq(documents.id, receipt.documentId));
  expect(await summary()).toEqual({ linkedDocumentCount: 0, generatedDocumentCount: 0, trashedDocumentCount: 1 });
});
