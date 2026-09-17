import { randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { expect, it, vi } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import { assets } from '../../../../../src/db/schema';
import { createAssetStorageKey } from '../../../../../src/modules/assets/domain/asset-storage-key';
import { DrizzleAssetCleanupRepository } from '../../../../../src/modules/assets/infrastructure/drizzle-asset-cleanup-repository';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

it('backfills nested live/history/receipt references without rewriting snapshots and blocks malformed legacy data', async () => {
  const url = requireIntegrationDatabaseUrl();
  const admin = new Client({ connectionString: url });
  const databaseName = `snapshot_assets_${randomUUID().replaceAll('-', '')}`;
  const targetUrl = new URL(url);
  targetUrl.pathname = `/${databaseName}`;
  const legacyFolder = await mkdtemp(join(tmpdir(), 'snapshot-asset-migrations-'));
  const migrationsFolder = fileURLToPath(new URL('../../../../../src/db/migrations/', import.meta.url));
  const connection = createDatabaseClient(targetUrl.href);
  const legacy = new Client({ connectionString: targetUrl.href });
  let created = false;
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    created = true;
    const journal = JSON.parse(await readFile(join(migrationsFolder, 'meta/_journal.json'), 'utf8')) as {
      entries: { idx: number; tag: string }[];
    };
    journal.entries = journal.entries.filter(entry => entry.idx <= 14);
    await mkdir(join(legacyFolder, 'meta'));
    await writeFile(join(legacyFolder, 'meta/_journal.json'), JSON.stringify(journal));
    for (const entry of journal.entries)
      await cp(join(migrationsFolder, `${entry.tag}.sql`), join(legacyFolder, `${entry.tag}.sql`));
    await migrate(connection.db, { migrationsFolder: legacyFolder });
    await legacy.connect();
    const actor = await seedWorkspaceOwner(connection.db);
    const broken = await seedWorkspaceOwner(connection.db);
    const old = new Date('2020-01-01');
    const ids = Array.from({ length: 5 }, () => randomUUID());
    const keys = ids.map((id, index) =>
      createAssetStorageKey({
        workspaceId: index === 4 ? broken.workspaceId : actor.workspaceId,
        assetId: id,
        createdAt: old,
        mimeType: 'image/png',
      }),
    );
    await connection.db.insert(assets).values(
      ids.map((id, index) => ({
        id,
        workspaceId: index === 4 ? broken.workspaceId : actor.workspaceId,
        uploadedBy: index === 4 ? broken.userId : actor.userId,
        filename: 'a.png',
        mimeType: 'image/png',
        size: 1,
        sha256: 'a'.repeat(64),
        storageKey: keys[index]!,
        createdAt: old,
      })),
    );
    const content = (assetId: string) => ({
      type: 'doc',
      content: [
        { type: 'diagram', attrs: { blockId: 'empty-diagram', sourceAssetId: null, previewAssetId: null } },
        {
          type: 'blockquote',
          attrs: { blockId: 'quote' },
          content: [
            {
              type: 'assetImage',
              attrs: { blockId: 'image', assetId, filename: 'a.png', mimeType: 'image/png', size: 1 },
            },
          ],
        },
      ],
    });
    const documentId = randomUUID(),
      brokenDocumentId = randomUUID(),
      versionId = randomUUID(),
      receiptId = randomUUID();
    await legacy.query(
      `INSERT INTO documents (id,workspace_id,title,content,content_schema_version,revision,created_at,updated_at)
      VALUES ($1,$2,'current',$3,7,1,$4,$4), ($5,$6,'malformed','{"type":"doc","content":"broken"}',7,1,$4,$4)`,
      [documentId, actor.workspaceId, JSON.stringify(content(ids[0]!)), old, brokenDocumentId, broken.workspaceId],
    );
    await legacy.query(
      `INSERT INTO document_versions (id,workspace_id,document_id,revision,content_schema_version,title,content,actor_id,source,reason,summary,created_at)
      VALUES ($1,$2,$3,1,7,'history',$4,$5,'api','initial','',$6)`,
      [versionId, actor.workspaceId, documentId, JSON.stringify(content(ids[1]!)), actor.userId, old],
    );
    await legacy.query(
      `INSERT INTO document_changes (workspace_id,document_id,actor_id,idempotency_key,request_hash,source,base_revision,resulting_revision,response,created_at)
      VALUES ($1,$2,$3,$4,'hash','api',1,2,$5,$6)`,
      [
        actor.workspaceId,
        documentId,
        actor.userId,
        receiptId,
        JSON.stringify({ document: { content: content(ids[2]!), contentSchemaVersion: 7 } }),
        old,
      ],
    );
    const before = await legacy.query('SELECT id, content, revision, updated_at FROM documents ORDER BY id');
    const receiptBefore = await legacy.query('SELECT response FROM document_changes');
    await migrate(connection.db, { migrationsFolder });
    expect((await legacy.query('SELECT id, content, revision, updated_at FROM documents ORDER BY id')).rows).toEqual(
      before.rows,
    );
    expect((await legacy.query('SELECT response FROM document_changes')).rows).toEqual(receiptBefore.rows);
    for (const [table, assetId] of [
      ['document_asset_references', ids[0]],
      ['document_version_asset_references', ids[1]],
      ['document_change_asset_references', ids[2]],
    ]) {
      expect((await legacy.query(`SELECT asset_id FROM ${table}`)).rows).toEqual([{ asset_id: assetId }]);
    }
    expect(
      (await legacy.query('SELECT asset_references_projected FROM documents WHERE id=$1', [brokenDocumentId])).rows,
    ).toEqual([{ asset_references_projected: false }]);
    const remove = vi.fn(async () => {});
    const result = await new DrizzleAssetCleanupRepository(connection.db).run(
      new Date('2020-01-02'),
      100,
      true,
      remove,
    );
    expect(result).toEqual({ candidates: 1, deleted: 1, failed: 0, blocked: 1 });
    expect(remove).toHaveBeenCalledExactlyOnceWith(keys[3]);
    // A pre-upgrade writer cannot leave a trusted marker after changing JSON.
    await legacy.query('UPDATE documents SET content_schema_version=999 WHERE id=$1', [documentId]);
    expect(
      (await legacy.query('SELECT asset_references_projected FROM documents WHERE id=$1', [documentId])).rows,
    ).toEqual([{ asset_references_projected: false }]);
  } finally {
    await legacy.end();
    await connection.close();
    if (created) await admin.query(`DROP DATABASE "${databaseName}"`);
    await admin.end();
    await rm(legacyFolder, { recursive: true, force: true });
  }
});
