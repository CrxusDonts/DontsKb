import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { expect, it } from 'vitest';
import { requireIntegrationDatabaseUrl } from '../support/integration-database';

it('upgrades existing captures and generation receipts without changing originals or revisions', async () => {
  const admin = new Pool({ connectionString: requireIntegrationDatabaseUrl() });
  const database = `capture_upgrade_${randomUUID().replaceAll('-', '')}`;
  const folder = await mkdtemp(join(tmpdir(), 'capture-upgrade-migrations-'));
  let pool: Pool | undefined;
  let created = false;
  try {
    await admin.query(`CREATE DATABASE "${database}"`);
    created = true;
    const url = new URL(requireIntegrationDatabaseUrl());
    url.pathname = `/${database}`;
    pool = new Pool({ connectionString: url.toString() });
    const db = drizzle(pool);
    await cp(new URL('../../src/db/migrations/', import.meta.url), folder, { recursive: true });
    const journalPath = join(folder, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8'));
    await writeFile(
      journalPath,
      JSON.stringify({ ...journal, entries: journal.entries.filter((entry: { idx: number }) => entry.idx < 17) }),
    );
    await migrate(db, { migrationsFolder: folder });
    const owner = randomUUID();
    const workspace = randomUUID();
    const activePage = randomUUID();
    const trashPage = randomUUID();
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    await pool.query(
      'INSERT INTO "user" (id,name,email,email_verified,created_at,updated_at) VALUES ($1,$2,$3,false,now(),now())',
      [owner, 'Upgrade fixture', `${owner}@example.test`],
    );
    await pool.query('INSERT INTO workspaces (id,name,created_at,updated_at) VALUES ($1,$2,now(),now())', [
      workspace,
      'Upgrade fixture',
    ]);
    for (const [id, status] of [
      [activePage, 'active'],
      [trashPage, 'trashed'],
    ]) {
      await pool.query(
        `INSERT INTO documents (id,workspace_id,title,content,content_schema_version,revision,status,trashed_at,trash_batch_id,created_at,updated_at)
         VALUES ($1,$2,$3,$4,2,1,$5,CASE WHEN $5='trashed' THEN now() END,CASE WHEN $5='trashed' THEN gen_random_uuid() END,now(),now())`,
        [id, workspace, 'Legacy page', JSON.stringify({ type: 'doc', content: [] }), status],
      );
    }
    for (const id of ids) {
      await pool.query(
        `INSERT INTO captures (id,workspace_id,actor_id,client_operation_id,request_hash,create_response,kind,source,raw_text,note,preview_status,revision,created_at,updated_at)
        VALUES ($1,$2,$3,$4,'fixture','{}','note','web','保留原始文本','保留备注','unavailable',7,now(),now())`,
        [id, workspace, owner, randomUUID()],
      );
    }
    await pool.query(
      'INSERT INTO capture_document_links (capture_id,workspace_id,document_id,created_at) VALUES ($1,$2,$3,now()),($4,$2,$5,now())',
      [ids[0], workspace, activePage, ids[1], trashPage],
    );
    await pool.query(
      `INSERT INTO capture_document_previews (client_operation_id,workspace_id,actor_id,capture_id,digest,payload,asset_ids,receipt,created_at)
      VALUES ($1,$2,$3,$4,'fixture','{}','[]',$5,now())`,
      [randomUUID(), workspace, owner, ids[0], JSON.stringify({ documentId: activePage, captureId: ids[0] })],
    );
    await writeFile(journalPath, JSON.stringify(journal));
    await migrate(db, { migrationsFolder: folder });
    for (const [index, id] of ids.entries()) {
      expect(
        (
          await pool.query('SELECT organization_state,archived_from,raw_text,note,revision FROM captures WHERE id=$1', [
            id,
          ])
        ).rows,
      ).toEqual([
        {
          organization_state: index === 0 ? 'organized' : 'pending',
          archived_from: null,
          raw_text: '保留原始文本',
          note: '保留备注',
          revision: 7,
        },
      ]);
    }
    expect(
      (await pool.query('SELECT generated FROM capture_document_links WHERE capture_id=$1', [ids[0]])).rows,
    ).toEqual([{ generated: true }]);
    expect(
      (await pool.query('SELECT generated FROM capture_document_links WHERE capture_id=$1', [ids[1]])).rows,
    ).toEqual([{ generated: false }]);
    await expect(pool.query("UPDATE captures SET organization_state='archived' WHERE id=$1", [ids[2]])).rejects.toThrow(
      'captures_archived_from_check',
    );
    await migrate(db, { migrationsFolder: folder });
  } finally {
    await pool?.end();
    if (created) await admin.query(`DROP DATABASE "${database}"`);
    await admin.end();
    await rm(folder, { recursive: true, force: true });
  }
}, 30_000);
