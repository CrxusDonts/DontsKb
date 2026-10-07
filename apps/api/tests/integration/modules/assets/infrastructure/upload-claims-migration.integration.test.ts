import { randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

it('upgrades existing pending/completed intents without changing asset metadata', async () => {
  const url = requireIntegrationDatabaseUrl();
  const admin = new Client({ connectionString: url });
  const databaseName = `upload_claims_${randomUUID().replaceAll('-', '')}`;
  const targetUrl = new URL(url);
  targetUrl.pathname = `/${databaseName}`;
  const folder = await mkdtemp(join(tmpdir(), 'upload-claims-migration-'));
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
    journal.entries = journal.entries.filter(entry => entry.idx <= 21);
    await mkdir(join(folder, 'meta'));
    await writeFile(join(folder, 'meta/_journal.json'), JSON.stringify(journal));
    for (const entry of journal.entries)
      await cp(join(migrationsFolder, `${entry.tag}.sql`), join(folder, `${entry.tag}.sql`));
    await migrate(connection.db, { migrationsFolder: folder });
    await legacy.connect();
    const actor = await seedWorkspaceOwner(connection.db);
    const pending = randomUUID();
    const completed = randomUUID();
    for (const [id, status] of [
      [pending, 'pending'],
      [completed, 'completed'],
    ]) {
      await legacy.query(
        `INSERT INTO asset_uploads (id, workspace_id, uploaded_by, storage_key, filename, mime_type, expected_size, created_at, expires_at, status) VALUES ($1,$2,$3,$4,'hello.txt','text/plain',5,now(),now()+interval '10 minutes',$5)`,
        [
          id,
          actor.workspaceId,
          actor.userId,
          `workspaces/${actor.workspaceId}/assets/2026/10/07/${id}/original.txt`,
          status,
        ],
      );
    }
    await legacy.query(
      `INSERT INTO assets (id, workspace_id, uploaded_by, storage_key, filename, mime_type, size, sha256, created_at, status) SELECT id,workspace_id,uploaded_by,storage_key,filename,mime_type,expected_size,repeat('a',64),created_at,'active' FROM asset_uploads WHERE id=$1`,
      [completed],
    );
    const before = (await legacy.query('SELECT to_jsonb(a) AS value FROM assets a')).rows;
    await migrate(connection.db, { migrationsFolder });
    await migrate(connection.db, { migrationsFolder });
    expect((await legacy.query('SELECT to_jsonb(a) AS value FROM assets a')).rows).toEqual(before);
    expect(
      (
        await legacy.query(
          'SELECT status, claim_token, claim_expires_at, next_cleanup_at FROM asset_uploads ORDER BY status',
        )
      ).rows,
    ).toEqual([
      { status: 'completed', claim_token: null, claim_expires_at: null, next_cleanup_at: null },
      { status: 'pending', claim_token: null, claim_expires_at: null, next_cleanup_at: null },
    ]);
    await expect(
      legacy.query("UPDATE asset_uploads SET status='completing' WHERE id=$1", [pending]),
    ).rejects.toMatchObject({ code: '23514' });
  } finally {
    await legacy.end();
    await connection.close();
    if (created) await admin.query(`DROP DATABASE "${databaseName}"`);
    await admin.end();
    await rm(folder, { recursive: true, force: true });
  }
});
