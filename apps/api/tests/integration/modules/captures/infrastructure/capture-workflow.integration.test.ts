import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import {
  captureDocumentLinks,
  captureWorkflowOperations,
  captures,
  documents,
  documentSearch,
  documentVersions,
  user,
  workspaces,
} from '../../../../../src/db/schema';
import {
  CaptureService,
  CaptureOperationConflictError,
  CaptureRevisionConflictError,
} from '../../../../../src/modules/captures/application/capture-service';
import { DrizzleCaptureRepository } from '../../../../../src/modules/captures/infrastructure/drizzle-capture-repository';
import { DrizzleCaptureDocumentWriter } from '../../../../../src/modules/captures/infrastructure/drizzle-capture-document-writer';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

describe('capture workflow atomic transactions', () => {
  const client = createDatabaseClient(requireIntegrationDatabaseUrl());
  const service = new CaptureService(new DrizzleCaptureRepository(client.db));
  const writer = new DrizzleCaptureDocumentWriter(client.db);
  let owner: Awaited<ReturnType<typeof seedWorkspaceOwner>>;
  const selection = async () =>
    Promise.all(
      ['第一份 原始资料', '第二份 原始资料'].map(async rawText => ({
        id: (await service.create(owner, { clientOperationId: randomUUID(), rawText, source: 'web' })).captureId,
        baseRevision: 1,
      })),
    );
  beforeAll(async () => {
    owner = await seedWorkspaceOwner(client.db, { member: true });
  });
  afterAll(async () => {
    if (owner) {
      await client.db.delete(captures).where(eq(captures.workspaceId, owner.workspaceId));
      await client.db.delete(documents).where(eq(documents.workspaceId, owner.workspaceId));
      await client.db.delete(workspaces).where(eq(workspaces.id, owner.workspaceId));
      await client.db.delete(user).where(eq(user.id, owner.userId));
    }
    await client.close();
  });
  it('archives directly, restores exact prior state, and replays a frozen batch receipt', async () => {
    const items = await selection();
    const input = { clientOperationId: randomUUID(), items, action: 'archive' as const };
    const archived = await writer.batch(owner, input);
    expect(archived.items.every(item => item.organizationState === 'archived' && item.revision === 2)).toBe(true);
    expect(await writer.batch(owner, input)).toEqual(archived);
    await expect(writer.batch(owner, { ...input, action: 'restore' })).rejects.toBeInstanceOf(
      CaptureOperationConflictError,
    );
    const restored = await writer.batch(owner, {
      clientOperationId: randomUUID(),
      items: items.map(item => ({ ...item, baseRevision: 2 })),
      action: 'restore',
    });
    expect(restored.items.every(item => item.organizationState === 'pending' && item.revision === 3)).toBe(true);
    expect(await writer.batch(owner, input)).toEqual(archived);
  });
  it('rejects a stale item without modifying any other item', async () => {
    const items = await selection();
    await service.update(owner, items[1]!.id, { baseRevision: 1, note: '其他位置的修改' });
    await expect(
      writer.batch(owner, { clientOperationId: randomUUID(), items, action: 'archive' }),
    ).rejects.toBeInstanceOf(CaptureRevisionConflictError);
    expect(await service.get(owner, items[0]!.id)).toMatchObject({ organizationState: 'pending', revision: 1 });
  });
  it('creates one page with all originals, history, projections, links and organized states; concurrent confirms share a receipt', async () => {
    const items = await selection();
    const input = { clientOperationId: randomUUID(), items: [...items].reverse(), title: '合并页面', parentId: null };
    const preview = await writer.mergePreview(owner, input);
    expect(preview.markdown.indexOf('第二份')).toBeLessThan(preview.markdown.indexOf('第一份'));
    expect(await writer.mergePreview(owner, input)).toEqual(preview);
    const [a, b] = await Promise.all([
      writer.mergeCommit(owner, preview.clientOperationId, preview.digest),
      writer.mergeCommit(owner, preview.clientOperationId, preview.digest),
    ]);
    expect(a).toEqual(b);
    const [doc] = await client.db.select().from(documents).where(eq(documents.id, a.documentId));
    expect(doc).toMatchObject({ title: '合并页面', revision: 1 });
    expect(doc!.content.content!.every(block => !!block.attrs?.blockId)).toBe(true);
    expect(
      await client.db.select().from(documentVersions).where(eq(documentVersions.documentId, a.documentId)),
    ).toHaveLength(1);
    const [search] = await client.db.select().from(documentSearch).where(eq(documentSearch.documentId, a.documentId));
    expect(search!.bodyText).toContain('第一份 原始资料');
    expect(search!.bodyText).toContain('第二份 原始资料');
    const links = await client.db
      .select()
      .from(captureDocumentLinks)
      .where(eq(captureDocumentLinks.documentId, a.documentId));
    expect(links).toHaveLength(2);
    expect(links.every(link => link.generated)).toBe(true);
    for (const item of items)
      expect(await service.get(owner, item.id)).toMatchObject({
        organizationState: 'organized',
        revision: 2,
        rawText: expect.stringContaining('原始资料'),
        organization: { generatedDocumentCount: 1 },
      });
    await writer.batch(owner, {
      clientOperationId: randomUUID(),
      items: items.map(item => ({ ...item, baseRevision: 2 })),
      action: 'archive',
    });
    const restored = await writer.batch(owner, {
      clientOperationId: randomUUID(),
      items: items.map(item => ({ ...item, baseRevision: 3 })),
      action: 'restore',
    });
    expect(restored.items.every(item => item.organizationState === 'organized')).toBe(true);
    expect(await writer.mergeCommit(owner, preview.clientOperationId, preview.digest)).toEqual(a);
  });
  it('binds confirmation to digest and all revisions; preview never creates a page', async () => {
    const items = await selection();
    const op = randomUUID();
    const preview = await writer.mergePreview(owner, {
      clientOperationId: op,
      items,
      title: '不得部分创建',
      parentId: null,
    });
    await expect(writer.mergeCommit(owner, op, '0'.repeat(64))).rejects.toBeInstanceOf(CaptureOperationConflictError);
    await service.update(owner, items[1]!.id, { baseRevision: 1, note: '变更' });
    await expect(writer.mergeCommit(owner, op, preview.digest)).rejects.toBeInstanceOf(CaptureRevisionConflictError);
    expect(
      await client.db
        .select()
        .from(documents)
        .where(and(eq(documents.workspaceId, owner.workspaceId), eq(documents.title, '不得部分创建'))),
    ).toHaveLength(0);
    expect((await service.get(owner, items[0]!.id)).revision).toBe(1);
  });
  it('rolls back page, history, projections, links and all states if receipt persistence fails', async () => {
    const items = await selection();
    const op = randomUUID();
    const preview = await writer.mergePreview(owner, {
      clientOperationId: op,
      items,
      title: '事务回滚专用页面',
      parentId: null,
    });
    const suffix = randomUUID().replaceAll('-', '');
    const fn = `capture_receipt_fail_${suffix}`;
    await client.db.execute(
      sql.raw(
        `CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.client_operation_id = '${op}'::uuid AND NEW.receipt IS NOT NULL THEN RAISE EXCEPTION 'injected receipt failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER ${fn} BEFORE UPDATE ON capture_workflow_operations FOR EACH ROW EXECUTE FUNCTION ${fn}();`,
      ),
    );
    try {
      await expect(writer.mergeCommit(owner, op, preview.digest)).rejects.toThrow();
      expect(
        await client.db
          .select()
          .from(documents)
          .where(and(eq(documents.workspaceId, owner.workspaceId), eq(documents.title, '事务回滚专用页面'))),
      ).toHaveLength(0);
      for (const item of items)
        expect(await service.get(owner, item.id)).toMatchObject({ organizationState: 'pending', revision: 1 });
      const [record] = await client.db
        .select()
        .from(captureWorkflowOperations)
        .where(eq(captureWorkflowOperations.clientOperationId, op));
      expect(record!.receipt).toBeNull();
    } finally {
      await client.db.execute(sql.raw(`DROP TRIGGER ${fn} ON capture_workflow_operations; DROP FUNCTION ${fn}();`));
    }
    const result = await writer.mergeCommit(owner, op, preview.digest);
    expect(result.items).toHaveLength(2);
  });
  it('filters organization state across the entire collection and binds cursor scope', async () => {
    const items = await selection();
    await writer.batch(owner, { clientOperationId: randomUUID(), items, action: 'archive' });
    const page = await service.list(owner, { organizationState: 'archived', limit: 1 });
    expect(page.items.every(item => item.organizationState === 'archived')).toBe(true);
    expect(page.nextCursor).toBeTruthy();
    await expect(service.list(owner, { organizationState: 'pending', cursor: page.nextCursor! })).rejects.toThrow();
  });
});
