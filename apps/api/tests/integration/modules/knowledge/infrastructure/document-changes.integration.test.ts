import { DocumentNotFoundError } from '../../../../../src/modules/knowledge/application/knowledge-errors';
import { DocumentService } from '../../../../../src/modules/knowledge/application/document-service';
import { DrizzleDocumentRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-repository';
import { createEmptyDocument } from '@dontskb/editor';
import type { DocumentId, UserId, WorkspaceId } from '@dontskb/shared';
import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import { assets, documents, documentVersions, user, workspaces } from '../../../../../src/db/schema';
import { AssetNotFoundError } from '../../../../../src/modules/assets/domain/asset';
import { Document, RevisionConflictError } from '../../../../../src/modules/knowledge/domain/document';
import { IdempotencyConflictError } from '../../../../../src/modules/knowledge/application/document-changes-errors';
import { DrizzleDocumentWriteAdapter } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';

if (!process.env.DATABASE_URL) throw new Error('Dedicated DATABASE_URL required.');
const client = createDatabaseClient(process.env.DATABASE_URL);
const writer = new DrizzleDocumentWriteAdapter(client.db);
afterAll(() => client.close());
async function fixture() {
  const workspaceId = randomUUID() as WorkspaceId,
    actorId = randomUUID() as UserId,
    documentId = randomUUID() as DocumentId;
  const now = new Date();
  await client.db
    .insert(user)
    .values({ id: actorId, name: 'Commands owner', email: `${actorId}@example.test`, createdAt: now, updatedAt: now });
  await client.db.insert(workspaces).values({ id: workspaceId, name: 'Commands', createdAt: now, updatedAt: now });
  await writer.persist({
    document: Document.create({
      id: documentId,
      workspaceId,
      title: 'Original',
      content: createEmptyDocument('start'),
      now,
    }),
    expectedRevision: null,
  });
  return {
    workspaceId,
    actorId,
    documentId,
    now,
    preview: false,
    request: {
      baseRevision: 1,
      idempotencyKey: randomUUID(),
      operations: [
        { type: 'replaceBlockContent' as const, blockId: 'start', content: [{ type: 'text', text: 'Changed' }] },
      ],
    },
  };
}
async function current(id: DocumentId) {
  return (await client.db.select().from(documents).where(eq(documents.id, id)))[0]!;
}
async function auditCount(id: DocumentId) {
  const result = await client.db.execute(
    sql`select count(*)::int as n from document_changes where document_id = ${id}`,
  );
  return result.rows[0]!.n;
}

describe('atomic document changes', () => {
  it('commits content, title, projections and before/after history at one revision', async () => {
    const input = await fixture();
    const result = await writer.change({ ...input, request: { ...input.request, title: '  New title  ' } });
    expect(result.document.revision).toBe(2);
    expect(result.document.title).toBe('New title');
    expect(result.changedBlockIds).toContain('start');
    expect(result.preview).toBe(false);
    const history = await client.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.documentId, input.documentId));
    expect(history.map(v => [v.reason, v.revision, v.source])).toEqual(
      expect.arrayContaining([
        ['before-change', 1, 'api'],
        ['change', 2, 'api'],
      ]),
    );
    expect(await auditCount(input.documentId)).toBe(1);
    const projection = await client.db.execute(
      sql`select body_text from document_search where document_id = ${input.documentId}`,
    );
    expect(projection.rows[0]!.body_text).toContain('Changed');
  });
  it('previews without writes, history or consuming the idempotency key', async () => {
    const input = await fixture();
    const before = await current(input.documentId);
    const preview = await writer.change({ ...input, preview: true });
    expect(preview.document.revision).toBe(2);
    expect(preview.preview).toBe(true);
    expect(await current(input.documentId)).toEqual(before);
    expect(await auditCount(input.documentId)).toBe(0);
    expect(
      await client.db.select().from(documentVersions).where(eq(documentVersions.documentId, input.documentId)),
    ).toEqual([]);
    expect((await writer.change(input)).replayed).toBe(false);
  });
  it('serializes simultaneous retries and replays original result even after a later write', async () => {
    const input = await fixture();
    const results = await Promise.all([writer.change(input), writer.change(input)]);
    expect(results.map(r => r.replayed).sort()).toEqual([false, true]);
    expect((await current(input.documentId)).revision).toBe(2);
    const second = {
      ...input,
      request: { ...input.request, baseRevision: 2, idempotencyKey: randomUUID(), title: 'Later' },
    };
    await writer.change(second);
    const replay = await writer.change(input);
    expect(replay.replayed).toBe(true);
    expect(replay.document.revision).toBe(2);
    expect(replay.document.updatedAt).toBeInstanceOf(Date);
    expect((await current(input.documentId)).revision).toBe(3);
    expect(await auditCount(input.documentId)).toBe(2);
  });
  it('rejects conflicting key payloads and stale revisions without changes', async () => {
    const input = await fixture();
    await writer.change(input);
    await expect(writer.change({ ...input, request: { ...input.request, title: 'different' } })).rejects.toBeInstanceOf(
      IdempotencyConflictError,
    );
    await expect(
      writer.change({ ...input, request: { ...input.request, idempotencyKey: randomUUID() } }),
    ).rejects.toBeInstanceOf(RevisionConflictError);
    expect((await current(input.documentId)).revision).toBe(2);
    expect(await auditCount(input.documentId)).toBe(1);
  });
  it('rejects a failing late operation without committing earlier operations', async () => {
    const input = await fixture();
    await expect(
      writer.change({
        ...input,
        request: {
          ...input.request,
          operations: [...input.request.operations, { type: 'replaceBlockContent', blockId: 'absent', content: [] }],
        },
      }),
    ).rejects.toThrow();
    expect((await current(input.documentId)).revision).toBe(1);
    expect(await auditCount(input.documentId)).toBe(0);
  });
  it('validates foreign or incomplete assets in preview and commit without side effects', async () => {
    const input = await fixture(),
      foreign = await fixture();
    for (const workspaceId of [foreign.workspaceId, input.workspaceId]) {
      const assetId = randomUUID();
      await client.db.insert(assets).values({
        id: assetId,
        workspaceId,
        uploadedBy: input.actorId,
        filename: 'image.png',
        mimeType: 'image/png',
        size: 10,
        sha256: 'a'.repeat(64),
        storageKey: `${assetId}/original.png`,
        status: workspaceId === input.workspaceId ? 'pending' : 'active',
        createdAt: input.now,
      });
      const request = {
        ...input.request,
        operations: [
          {
            type: 'insertBlocks' as const,
            parentBlockId: null,
            beforeBlockId: null,
            blocks: [
              {
                type: 'assetImage',
                attrs: { blockId: 'image', assetId, filename: 'image.png', mimeType: 'image/png', size: 10, alt: '' },
              },
            ],
          },
        ],
      };
      for (const preview of [true, false])
        await expect(writer.change({ ...input, request, preview })).rejects.toBeInstanceOf(AssetNotFoundError);
    }
    expect((await current(input.documentId)).revision).toBe(1);
    expect(await auditCount(input.documentId)).toBe(0);
  });
  it('only accepts one of two concurrent different commands at the same revision', async () => {
    const input = await fixture();
    const outcomes = await Promise.allSettled([
      writer.change(input),
      writer.change({ ...input, request: { ...input.request, idempotencyKey: randomUUID(), title: 'Other' } }),
    ]);
    expect(outcomes.filter(value => value.status === 'fulfilled')).toHaveLength(1);
    const rejected = outcomes.find(value => value.status === 'rejected');
    expect(rejected?.status === 'rejected' && rejected.reason instanceof RevisionConflictError).toBe(true);
    expect((await current(input.documentId)).revision).toBe(2);
    expect(await auditCount(input.documentId)).toBe(1);
  });
  it('rolls back content, projections and history if receipt insertion fails', async () => {
    const input = await fixture();
    const suffix = randomUUID().replaceAll('-', '');
    const fn = `reject_receipt_${suffix}`,
      trigger = `reject_receipt_trigger_${suffix}`;
    // These identifiers and the UUID literal are generated solely by this test.
    await client.db.execute(
      sql.raw(
        `CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'receipt storage unavailable'; END $$`,
      ),
    );
    await client.db.execute(
      sql.raw(
        `CREATE TRIGGER ${trigger} BEFORE INSERT ON document_changes FOR EACH ROW WHEN (NEW.document_id = '${input.documentId}'::uuid) EXECUTE FUNCTION ${fn}()`,
      ),
    );
    try {
      await expect(writer.change(input)).rejects.toThrow();
      expect((await current(input.documentId)).revision).toBe(1);
      expect((await current(input.documentId)).content).toEqual(createEmptyDocument('start'));
      expect(await auditCount(input.documentId)).toBe(0);
      expect(
        await client.db.select().from(documentVersions).where(eq(documentVersions.documentId, input.documentId)),
      ).toEqual([]);
      const projection = await client.db.execute(
        sql`select body_text from document_search where document_id = ${input.documentId}`,
      );
      expect(projection.rows[0]!.body_text).not.toContain('Changed');
    } finally {
      await client.db.execute(sql.raw(`DROP TRIGGER ${trigger} ON document_changes`));
      await client.db.execute(sql.raw(`DROP FUNCTION ${fn}()`));
    }
  });
  it('reuses a key across JSON object key order without repeating the command', async () => {
    const input = await fixture();
    await writer.change(input);
    const replay = await writer.change({
      ...input,
      request: {
        operations: input.request.operations,
        idempotencyKey: input.request.idempotencyKey,
        baseRevision: input.request.baseRevision,
      },
    });
    expect(replay.replayed).toBe(true);
    expect(await auditCount(input.documentId)).toBe(1);
  });
  it('does not expose a document across workspace boundaries', async () => {
    const input = await fixture(),
      foreign = await fixture();
    await expect(writer.change({ ...input, workspaceId: foreign.workspaceId })).rejects.toThrow();
    expect((await current(input.documentId)).revision).toBe(1);
  });
});

it('previews and commits semantic media replacement with authoritative metadata and net summary', async () => {
  const input = await fixture();
  const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  for (const [i, id] of ids.entries())
    await client.db.insert(assets).values({
      id,
      workspaceId: input.workspaceId,
      uploadedBy: input.actorId,
      filename: `asset-${i}.png`,
      mimeType: i === 2 ? 'text/plain' : 'image/png',
      size: 10 + i,
      sha256: 'test',
      storageKey: `test/${id}`,
      createdAt: input.now,
    });
  const image = {
    type: 'assetImage',
    attrs: {
      blockId: 'image',
      assetId: ids[0],
      filename: 'original.png',
      mimeType: 'image/png',
      size: 1,
      widthPercent: 40,
      alignment: 'right',
      alt: '保留说明',
    },
  };
  const diagram = {
    type: 'diagram',
    attrs: { blockId: 'diagram', title: '架构', sourceAssetId: null, previewAssetId: null },
  };
  await writer.change({
    ...input,
    request: {
      ...input.request,
      operations: [{ type: 'insertBlocks', parentBlockId: null, beforeBlockId: null, blocks: [image, diagram] }],
    },
  });
  const replacement = {
    ...input,
    request: {
      baseRevision: 2,
      idempotencyKey: randomUUID(),
      operations: [
        { type: 'replaceImage' as const, blockId: 'image', assetId: ids[1]! },
        { type: 'replaceDiagram' as const, blockId: 'diagram', sourceAssetId: ids[2]!, previewAssetId: ids[3]! },
      ],
    },
  };
  const preview = await writer.change({ ...replacement, preview: true });
  expect((await current(input.documentId)).revision).toBe(2);
  const committed = await writer.change(replacement);
  expect(committed.summary).toEqual(preview.summary);
  expect(committed.summary).toEqual({
    titleChanged: false,
    blocks: [
      { blockId: 'image', changes: ['resources'] },
      { blockId: 'diagram', changes: ['resources'] },
    ],
  });
  expect(committed.document.content.content?.[1]?.attrs).toMatchObject({
    assetId: ids[1],
    filename: 'asset-1.png',
    size: 11,
    widthPercent: 40,
    alignment: 'right',
    alt: '保留说明',
  });
  expect((await writer.change(replacement)).summary).toEqual(committed.summary);
  await expect(
    writer.change({
      ...replacement,
      request: {
        ...replacement.request,
        baseRevision: 3,
        idempotencyKey: randomUUID(),
        operations: [{ type: 'replaceImage', blockId: 'image', assetId: ids[2]! }],
      },
    }),
  ).rejects.toThrow();
  expect((await current(input.documentId)).revision).toBe(3);
});

it('replays a successful command after trash without exposing a receipt to another actor or workspace', async () => {
  const input = await fixture();
  await writer.change(input);
  const service = new DocumentService(new DrizzleDocumentRepository(client.db), writer);
  await service.trash({ workspaceId: input.workspaceId, userId: input.actorId }, input.documentId, {
    baseRevision: 2,
    now: new Date(),
  });
  const replay = await writer.change(input);
  expect(replay.replayed).toBe(true);
  expect(replay.document.revision).toBe(2);
  expect((await current(input.documentId)).status).toBe('trashed');
  await expect(writer.change({ ...input, actorId: randomUUID() as UserId })).rejects.toBeInstanceOf(
    DocumentNotFoundError,
  );
  await expect(writer.change({ ...input, workspaceId: randomUUID() as WorkspaceId })).rejects.toBeInstanceOf(
    DocumentNotFoundError,
  );
  await expect(writer.change({ ...input, preview: true })).rejects.toBeInstanceOf(DocumentNotFoundError);
  await expect(
    writer.change({ ...input, request: { ...input.request, title: 'Changed payload' } }),
  ).rejects.toBeInstanceOf(IdempotencyConflictError);
});
