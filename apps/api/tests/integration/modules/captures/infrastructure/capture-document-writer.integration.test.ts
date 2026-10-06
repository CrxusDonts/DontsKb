import { randomUUID } from 'node:crypto';
import type { EditorBlock } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import {
  assets,
  captureDocumentPreviews,
  captures,
  documentAssetReferences,
  documentLinks,
  documentSearch,
  documents,
  documentVersions,
  user,
  workspaces,
} from '../../../../../src/db/schema';
import type { CaptureDocumentPreview } from '../../../../../src/modules/captures/application/capture-document-port';
import {
  CaptureAccessDeniedError,
  CaptureAssetNotFoundError,
  CaptureNotFoundError,
  CaptureOperationConflictError,
  CaptureRevisionConflictError,
  CaptureService,
} from '../../../../../src/modules/captures/application/capture-service';
import {
  captureDocumentPreviewLifetimeMs,
  DrizzleCaptureDocumentWriter,
} from '../../../../../src/modules/captures/infrastructure/drizzle-capture-document-writer';
import { DrizzleCaptureRepository } from '../../../../../src/modules/captures/infrastructure/drizzle-capture-repository';
import { Document } from '../../../../../src/modules/knowledge/domain/document';
import { DrizzleDocumentWriteAdapter } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

const commit = (p: CaptureDocumentPreview) => ({
  baseRevision: p.captureRevision,
  title: p.title,
  markdown: p.markdown,
  parentId: p.parentId,
  digest: p.digest,
  clientOperationId: p.clientOperationId,
});
describe('capture document transaction', () => {
  const client = createDatabaseClient(requireIntegrationDatabaseUrl());
  const capturesService = new CaptureService(new DrizzleCaptureRepository(client.db));
  const writer = new DrizzleCaptureDocumentWriter(client.db);
  let actor: ActorContext;
  let other: ActorContext;
  let outsider: ActorContext;
  let assetId: string;
  beforeAll(async () => {
    actor = await seedWorkspaceOwner(client.db, { member: true });
    other = await seedWorkspaceOwner(client.db, { member: true });
    outsider = await seedWorkspaceOwner(client.db, { member: false });
    assetId = randomUUID();
    await client.db.insert(assets).values({
      id: assetId,
      workspaceId: actor.workspaceId,
      uploadedBy: actor.userId,
      filename: '参考.png',
      mimeType: 'image/png',
      size: 10,
      sha256: 'a'.repeat(64),
      storageKey: `test/${assetId}`,
      status: 'active',
      createdAt: new Date(),
    });
  });
  afterAll(async () => {
    for (const owner of [actor, other, outsider]) {
      if (!owner) continue;
      await client.db.delete(captures).where(eq(captures.workspaceId, owner.workspaceId));
      await client.db.delete(documents).where(eq(documents.workspaceId, owner.workspaceId));
      await client.db.delete(assets).where(eq(assets.workspaceId, owner.workspaceId));
      await client.db.delete(workspaces).where(eq(workspaces.id, owner.workspaceId));
      await client.db.delete(user).where(eq(user.id, owner.userId));
    }
    await client.close();
  });
  async function capture(assetIds: string[] = []) {
    return (
      await capturesService.create(actor, {
        clientOperationId: randomUUID(),
        rawText: '# 摘录\n![bad](https://remote.test/image)',
        note: '我的备注',
        sourceUrl: 'https://source.test/a',
        source: 'web',
        assetIds,
      })
    ).captureId;
  }
  async function page(owner = actor) {
    const doc = Document.create({
      id: randomUUID() as DocumentId,
      workspaceId: owner.workspaceId,
      title: '目标页面',
      content: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: randomUUID() } }] },
      now: new Date(),
    });
    await new DrizzleDocumentWriteAdapter(client.db).persist({ document: doc, expectedRevision: null });
    return doc.snapshot().id;
  }
  it('atomically creates final content, block ids, projections, assets, initial version and relation while retaining capture', async () => {
    const id = await capture([assetId]);
    const parentId = await page();
    const preview = await writer.preview(actor, id, { baseRevision: 1, title: '搜索参考', parentId });
    const result = await writer.createDocumentFromCapture(actor, id, commit(preview));
    expect(result.captureRevision).toBe(2);
    expect((await capturesService.get(actor, id)).rawText).toContain('# 摘录');
    const [doc] = await client.db.select().from(documents).where(eq(documents.id, result.documentId));
    expect(doc).toMatchObject({ title: '搜索参考', parentId, revision: 1 });
    expect(doc!.content.content!.every(block => !!block.attrs?.blockId)).toBe(true);
    const [search] = await client.db
      .select()
      .from(documentSearch)
      .where(eq(documentSearch.documentId, result.documentId));
    expect(search!.bodyText).toContain('我的备注');
    expect(search!.bodyText).toContain('# 摘录');
    expect(
      await client.db
        .select()
        .from(documentAssetReferences)
        .where(eq(documentAssetReferences.documentId, result.documentId)),
    ).toEqual([expect.objectContaining({ assetId })]);
    expect(
      await client.db.select().from(documentVersions).where(eq(documentVersions.documentId, result.documentId)),
    ).toHaveLength(1);
    expect(
      await client.db.select().from(documentLinks).where(eq(documentLinks.sourceDocumentId, result.documentId)),
    ).toHaveLength(0);
    expect(await writer.links(actor, id)).toEqual([
      expect.objectContaining({ documentId: result.documentId, title: '搜索参考' }),
    ]);
  });
  it('serializes concurrent commits and replays original receipt after capture/page changes or trash', async () => {
    const id = await capture();
    const p = await writer.preview(actor, id, { baseRevision: 1, parentId: null });
    const input = commit(p);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => writer.createDocumentFromCapture(actor, id, input)),
    );
    expect(new Set(results.map(r => r.documentId)).size).toBe(1);
    await capturesService.trash(actor, id, 2);
    await client.db
      .update(documents)
      .set({ title: '修改后', status: 'trashed', trashedAt: new Date(), trashBatchId: randomUUID() })
      .where(eq(documents.id, results[0]!.documentId));
    expect(await writer.createDocumentFromCapture(actor, id, input)).toEqual(results[0]);
    await expect(writer.createDocumentFromCapture(actor, id, { ...input, title: 'tamper' })).rejects.toThrow(
      CaptureOperationConflictError,
    );
  });
  it('rejects missing preview, tampered content, stale revision and cross-workspace or trashed parents', async () => {
    const id = await capture();
    const parentId = await page();
    const p = await writer.preview(actor, id, { baseRevision: 1, parentId });
    await expect(writer.createDocumentFromCapture(actor, id, { ...commit(p), markdown: 'arbitrary' })).rejects.toThrow(
      CaptureOperationConflictError,
    );
    await expect(
      writer.createDocumentFromCapture(actor, id, { ...commit(p), clientOperationId: randomUUID() }),
    ).rejects.toThrow(CaptureOperationConflictError);
    await expect(writer.preview(actor, id, { baseRevision: 1, parentId: await page(other) })).rejects.toThrow(
      CaptureNotFoundError,
    );
    await client.db
      .update(documents)
      .set({ status: 'trashed', trashedAt: new Date(), trashBatchId: randomUUID() })
      .where(eq(documents.id, parentId));
    await expect(writer.createDocumentFromCapture(actor, id, commit(p))).rejects.toThrow(CaptureRevisionConflictError);
    await capturesService.update(actor, id, { baseRevision: 1, note: 'changed' });
    await expect(writer.createDocumentFromCapture(actor, id, commit(p))).rejects.toThrow(CaptureRevisionConflictError);
    expect(await writer.links(actor, id)).toHaveLength(0);
  });
  it('keeps the immutable preview stable when background metadata changes without a revision', async () => {
    const id = await capture();
    const p = await writer.preview(actor, id, { baseRevision: 1, parentId: null });
    await client.db.update(captures).set({ previewTitle: 'New metadata' }).where(eq(captures.id, id));
    const receipt = await writer.createDocumentFromCapture(actor, id, commit(p));
    const [doc] = await client.db.select().from(documents).where(eq(documents.id, receipt.documentId));
    expect(doc!.title).toBe(p.title);
  });
  it('rechecks attachment state and rolls back the document when final relation insertion fails', async () => {
    const id = await capture([assetId]);
    const p = await writer.preview(actor, id, { baseRevision: 1, parentId: null });
    await client.db.update(assets).set({ status: 'deleting' }).where(eq(assets.id, assetId));
    await expect(writer.createDocumentFromCapture(actor, id, commit(p))).rejects.toThrow(CaptureAssetNotFoundError);
    await client.db.update(assets).set({ status: 'active' }).where(eq(assets.id, assetId));
    await client.db.execute(
      sql.raw(
        `CREATE FUNCTION capture_task13_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.capture_id = '${id}' THEN RAISE EXCEPTION 'test relation failure'; END IF; RETURN NEW; END $$`,
      ),
    );
    await client.db.execute(
      sql.raw(
        'CREATE TRIGGER capture_task13_fail BEFORE INSERT ON capture_document_links FOR EACH ROW EXECUTE FUNCTION capture_task13_fail()',
      ),
    );
    const workspaceDocuments = () =>
      client.db
        .select({ id: documents.id })
        .from(documents)
        .where(eq(documents.workspaceId, actor.workspaceId))
        .orderBy(documents.id);
    const before = await workspaceDocuments();
    try {
      await expect(writer.createDocumentFromCapture(actor, id, commit(p))).rejects.toThrow();
      expect(await workspaceDocuments()).toEqual(before);
      expect(await capturesService.get(actor, id)).toMatchObject({
        organizationState: 'pending',
        revision: 1,
        rawText: '# 摘录\n![bad](https://remote.test/image)',
      });
    } finally {
      await client.db.execute(sql.raw('DROP TRIGGER capture_task13_fail ON capture_document_links'));
      await client.db.execute(sql.raw('DROP FUNCTION capture_task13_fail()'));
    }
    expect((await writer.createDocumentFromCapture(actor, id, commit(p))).captureRevision).toBe(2);
  });
  it('links as an atomic batch and unlink updates organization without editing page or raw capture', async () => {
    const id = await capture();
    const a = await page();
    const b = await page();
    const foreign = await page(other);
    await expect(writer.link(actor, id, [a, foreign])).rejects.toThrow(CaptureNotFoundError);
    expect(await writer.links(actor, id)).toEqual([]);
    const first = await writer.link(actor, id, [a, b, a]);
    expect(await writer.link(actor, id, [a, b])).toEqual(first);
    await writer.unlink(actor, id, a);
    await writer.unlink(actor, id, a);
    expect(await writer.links(actor, id)).toHaveLength(1);
    expect(await capturesService.get(actor, id)).toMatchObject({
      organizationState: 'organized',
      rawText: '# 摘录\n![bad](https://remote.test/image)',
    });
    expect((await client.db.select().from(documents).where(eq(documents.id, a)))[0]!.revision).toBe(1);
    await expect(writer.links(other, id)).rejects.toThrow(CaptureNotFoundError);
    await expect(writer.links(outsider, id)).rejects.toThrow(CaptureAccessDeniedError);
    await capturesService.trash(actor, id, (await capturesService.get(actor, id)).revision);
    await expect(writer.link(actor, id, [a])).rejects.toThrow(CaptureRevisionConflictError);
  });
  it('derives a valid title from long indented and supplementary Unicode input', async () => {
    for (const rawText of [' '.repeat(1000) + '内容', 'a' + '😀'.repeat(300)]) {
      const id = (await capturesService.create(actor, { clientOperationId: randomUUID(), rawText, source: 'web' }))
        .captureId;
      const p = await writer.preview(actor, id, { baseRevision: 1, parentId: null });
      expect(p.title.trim().length).toBeGreaterThan(0);
      expect(p.title.length).toBeLessThanOrEqual(500);
      expect(p.title).not.toMatch(/[\uD800-\uDBFF]$/);
      await expect(writer.createDocumentFromCapture(actor, id, commit(p))).resolves.toMatchObject({
        captureId: id,
        captureRevision: 2,
      });
    }
  });
  it('expires only unsubmitted previews after 30 days, cleans at most 50 per request and keeps original receipts', async () => {
    const id = await capture();
    const now = new Date('2026-09-13T00:00:00Z');
    const timed = new DrizzleCaptureDocumentWriter(client.db, () => now);
    const submitted = await timed.preview(actor, id, { baseRevision: 1, parentId: null });
    const receipt = await timed.createDocumentFromCapture(actor, id, commit(submitted));
    const pending: CaptureDocumentPreview[] = [];
    for (let i = 0; i < 55; i++) pending.push(await timed.preview(actor, id, { baseRevision: 2, parentId: null }));
    const fresh = await timed.preview(actor, id, { baseRevision: 2, parentId: null });
    const old = new Date(now.getTime() - captureDocumentPreviewLifetimeMs);
    await client.db
      .update(captureDocumentPreviews)
      .set({ createdAt: old })
      .where(
        inArray(captureDocumentPreviews.clientOperationId, [
          submitted.clientOperationId,
          ...pending.map(p => p.clientOperationId),
        ]),
      );
    await expect(timed.createDocumentFromCapture(actor, id, commit(pending[0]!))).rejects.toThrow(
      CaptureOperationConflictError,
    );
    const selected = () =>
      client.db.select().from(captureDocumentPreviews).where(eq(captureDocumentPreviews.captureId, id));
    expect(await selected()).toHaveLength(57);
    await timed.preview(actor, id, { baseRevision: 2, parentId: null });
    const remaining = await selected();
    expect(remaining).toHaveLength(8); // 57 - a bounded 50 + one new preview.
    expect(remaining.some(row => row.clientOperationId === fresh.clientOperationId)).toBe(true);
    expect(remaining.find(row => row.clientOperationId === submitted.clientOperationId)?.receipt).toEqual(receipt);
    expect(await timed.createDocumentFromCapture(actor, id, commit(submitted))).toEqual(receipt);
    await timed.preview(actor, id, { baseRevision: 2, parentId: null });
    expect(
      (await selected()).filter(row => row.receipt === null && row.createdAt.getTime() <= old.getTime()),
    ).toHaveLength(0);
    expect(await timed.createDocumentFromCapture(actor, id, commit(submitted))).toEqual(receipt);
  });
  it('skips a preview row locked by an in-flight transaction and rechecks expiry when committing', async () => {
    const id = await capture();
    const now = new Date('2026-09-13T00:00:00Z');
    const timed = new DrizzleCaptureDocumentWriter(client.db, () => now);
    const p = await timed.preview(actor, id, { baseRevision: 1, parentId: null });
    await client.db
      .update(captureDocumentPreviews)
      .set({ createdAt: new Date(now.getTime() - captureDocumentPreviewLifetimeMs) })
      .where(eq(captureDocumentPreviews.clientOperationId, p.clientOperationId));
    let unlock!: () => void;
    let ready!: () => void;
    const gate = new Promise<void>(resolve => {
      unlock = resolve;
    });
    const acquired = new Promise<void>(resolve => {
      ready = resolve;
    });
    const holding = client.db.transaction(async tx => {
      await tx
        .select()
        .from(captureDocumentPreviews)
        .where(eq(captureDocumentPreviews.clientOperationId, p.clientOperationId))
        .for('update');
      ready();
      await gate;
    });
    await acquired;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        timed.preview(actor, id, { baseRevision: 1, parentId: null }),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error('cleanup blocked behind row lock')), 2000);
        }),
      ]);
      expect(
        await client.db
          .select()
          .from(captureDocumentPreviews)
          .where(eq(captureDocumentPreviews.clientOperationId, p.clientOperationId)),
      ).toHaveLength(1);
    } finally {
      if (timeout) clearTimeout(timeout);
      unlock();
      await holding;
    }
    await expect(timed.createDocumentFromCapture(actor, id, commit(p))).rejects.toThrow(CaptureOperationConflictError);
    await timed.preview(actor, id, { baseRevision: 1, parentId: null });
    expect(
      await client.db
        .select()
        .from(captureDocumentPreviews)
        .where(
          and(
            eq(captureDocumentPreviews.clientOperationId, p.clientOperationId),
            isNull(captureDocumentPreviews.receipt),
          ),
        ),
    ).toHaveLength(0);
    expect(await capturesService.get(actor, id)).toMatchObject({
      organizationState: 'pending',
      revision: 1,
      rawText: '# 摘录\n![bad](https://remote.test/image)',
    });
  });

  it('persists the literal preview text and line breaks unchanged in the final document snapshot', async () => {
    const rawText =
      '&amp; &lt; <br>\nabc\n===\n\n\n    四个空格\n\t缩进\n> 引用\n1. 条目\n```js\nhello\n```\nwww.example.com\n\n\t  ';
    const id = (
      await capturesService.create(actor, { clientOperationId: randomUUID(), rawText, note: rawText, source: 'web' })
    ).captureId;
    const p = await writer.preview(actor, id, { baseRevision: 1, parentId: null });
    const receipt = await writer.createDocumentFromCapture(actor, id, commit(p));
    const [doc] = await client.db.select().from(documents).where(eq(documents.id, receipt.documentId));
    const literal = (node: EditorBlock): string =>
      node.type === 'hardBreak' ? '\n' : (node.text ?? node.content?.map(literal).join('') ?? '');
    expect(doc!.content.content?.map(node => node.type)).toEqual(['heading', 'paragraph', 'heading', 'paragraph']);
    expect(doc!.content.content?.filter(node => node.type === 'paragraph').map(literal)).toEqual([
      rawText.trim(),
      rawText,
    ]);
  });
});
