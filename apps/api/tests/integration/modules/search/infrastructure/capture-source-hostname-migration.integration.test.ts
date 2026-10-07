import { randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import {
  backfillCaptureSourceHostnames,
  assertCaptureSourceHostnamesReady,
} from '../../../../../src/modules/search/infrastructure/capture-source-hostname-projection';
import { SearchService } from '../../../../../src/modules/search/application/search-service';
import { PostgresSearchAdapter } from '../../../../../src/modules/search/infrastructure/postgres-search-adapter';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

it('upgrades existing non-canonical sources through nullable SQL migration and WHATWG application backfill', async () => {
  const url = requireIntegrationDatabaseUrl();
  const admin = new Client({ connectionString: url });
  const databaseName = `capture_host_upgrade_${randomUUID().replaceAll('-', '')}`;
  const targetUrl = new URL(url);
  targetUrl.pathname = `/${databaseName}`;
  const legacyFolder = await mkdtemp(join(tmpdir(), 'capture-host-migrations-'));
  const migrationsFolder = fileURLToPath(new URL('../../../../../src/db/migrations/', import.meta.url));
  const connection = createDatabaseClient(targetUrl.href);
  let created = false;
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    created = true;
    const journal = JSON.parse(await readFile(join(migrationsFolder, 'meta/_journal.json'), 'utf8')) as {
      entries: { idx: number; tag: string }[];
    };
    journal.entries = journal.entries.filter(entry => entry.idx <= 10);
    await mkdir(join(legacyFolder, 'meta'));
    await writeFile(join(legacyFolder, 'meta/_journal.json'), JSON.stringify(journal));
    for (const entry of journal.entries)
      await cp(join(migrationsFolder, `${entry.tag}.sql`), join(legacyFolder, `${entry.tag}.sql`));
    await migrate(connection.db, { migrationsFolder: legacyFolder });
    const actor = await seedWorkspaceOwner(connection.db, { member: true });
    const legacy = new Client({ connectionString: targetUrl.href });
    await legacy.connect();
    try {
      for (const source of [
        'https:legacy-upgrade.test/article?token=secret#private',
        'HTTPS:/legacy-upgrade.test/article?token=secret#private',
        String.raw`https:\\legacy-upgrade.test\article?token=secret#private`,
      ]) {
        await legacy.query(
          `INSERT INTO captures
          (id, workspace_id, actor_id, client_operation_id, request_hash, create_response, kind, source, raw_text, source_url, preview_status, revision, created_at, updated_at)
          VALUES ($1, $2, $3, $4, 'unchanged-hash', '{}'::jsonb, 'quote', 'web', '独立摘录', $5, 'ready', 1, now(), now())`,
          [randomUUID(), actor.workspaceId, actor.userId, randomUUID(), source],
        );
      }
      const before = await legacy.query(
        'SELECT id, source_url, request_hash, revision, updated_at FROM captures ORDER BY id',
      );
      await migrate(connection.db, { migrationsFolder });
      const pending = await legacy.query('SELECT source_hostname FROM captures');
      expect(pending.rows.every(row => row.source_hostname === null)).toBe(true);
      const search = new SearchService(new PostgresSearchAdapter(connection.db));
      await expect(search.search(actor, { query: 'legacy-upgrade.test', scope: 'captures' })).rejects.toThrow();
      await expect(assertCaptureSourceHostnamesReady(connection.db)).rejects.toThrow();
      await backfillCaptureSourceHostnames(connection.db);
      await backfillCaptureSourceHostnames(connection.db);
      await assertCaptureSourceHostnamesReady(connection.db);
      const page = await search.search(actor, { query: 'legacy-upgrade.test', scope: 'captures' });
      expect(page.items).toHaveLength(3);
      for (const item of page.items)
        expect(item).toMatchObject({ type: 'capture', title: 'legacy-upgrade.test', snippet: 'legacy-upgrade.test' });
      const after = await legacy.query(
        'SELECT id, source_url, request_hash, revision, updated_at FROM captures ORDER BY id',
      );
      expect(after.rows).toEqual(before.rows);
    } finally {
      await legacy.end();
    }
  } finally {
    await connection.close();
    if (created) await admin.query(`DROP DATABASE "${databaseName}"`);
    await admin.end();
    await rm(legacyFolder, { recursive: true, force: true });
  }
});
