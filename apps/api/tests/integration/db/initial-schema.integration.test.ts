import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { CURRENT_CONTENT_SCHEMA_VERSION } from '@dontskb/editor';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { describe, expect, it } from 'vitest';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');

describe('initial database schema', () => {
  it('boots an empty database with current constraints/search and safely reruns after a write', async () => {
    const migrationsUrl = new URL('../../../src/db/migrations/', import.meta.url);
    const migrationsFolder = fileURLToPath(migrationsUrl);
    // This is the deployable entrypoint, not a copied version of its DDL.
    await readFile(new URL('0000_init.sql', migrationsUrl), 'utf8');
    const databaseName = `dontskb_schema_${randomUUID().replaceAll('-', '')}`;
    const admin = new Client({ connectionString: databaseUrl });
    const targetUrl = new URL(databaseUrl);
    targetUrl.pathname = `/${databaseName}`;
    const target = new Client({ connectionString: targetUrl.href });
    let created = false;
    let connected = false;
    await admin.connect();
    try {
      await admin.query(`CREATE DATABASE "${databaseName}"`);
      created = true;
      await target.connect();
      connected = true;
      const db = drizzle(target);
      await migrate(db, { migrationsFolder });
      const tables = await target.query<{ tablename: string }>(
        "select tablename from pg_tables where schemaname = 'public' order by tablename",
      );
      expect(tables.rows.map(row => row.tablename)).toEqual([
        'account',
        'agent_asset_references',
        'agent_checkpoint_entries',
        'agent_checkpoints',
        'agent_conversations',
        'agent_events',
        'agent_message_contexts',
        'agent_messages',
        'agent_operations',
        'agent_proposals',
        'agent_run_steps',
        'agent_runs',
        'asset_uploads',
        'assets',
        'auth_refresh_tokens',
        'auth_sessions',
        'document_asset_references',
        'document_changes',
        'document_links',
        'document_navigation',
        'document_search',
        'document_tags',
        'document_versions',
        'documents',
        'session',
        'tags',
        'user',
        'verification',
        'workspace_members',
        'workspace_settings',
        'workspaces',
      ]);
      expect((await target.query("select extname from pg_extension where extname = 'pg_trgm'")).rowCount).toBe(1);
      const documentId = randomUUID();
      const workspaceId = randomUUID();
      await target.query(
        `insert into documents (id, workspace_id, title, content, content_schema_version, revision, created_at, updated_at)
        values ($1, $2, 'Architecture', '{"type":"doc","content":[]}', $3, 1, now(), now())`,
        [documentId, workspaceId, CURRENT_CONTENT_SCHEMA_VERSION],
      );
      expect(
        (await target.query('select content_schema_version from documents where id = $1', [documentId])).rows,
      ).toEqual([{ content_schema_version: CURRENT_CONTENT_SCHEMA_VERSION }]);
      // The column has no default on purpose: a fallback number in DDL drifts behind
      // packages/editor and silently mislabels rows, so forgetting it must fail.
      await expect(
        target.query(
          `insert into documents (id, workspace_id, title, content, revision, created_at, updated_at)
        values ($1, $2, 'Unversioned', '{"type":"doc","content":[]}', 1, now(), now())`,
          [randomUUID(), workspaceId],
        ),
      ).rejects.toMatchObject({ code: '23504' });
      await target.query(
        `insert into document_search (document_id, workspace_id, title, body_text, updated_at)
        values ($1, $2, 'Architecture', 'Chinese knowledge', now())`,
        [documentId, workspaceId],
      );
      expect(
        (
          await target.query(
            "select document_id from document_search where search_vector @@ plainto_tsquery('simple', 'Architecture')",
          )
        ).rows,
      ).toEqual([{ document_id: documentId }]);
      await expect(
        target.query(
          `insert into documents (id, workspace_id, parent_id, title, content, content_schema_version, revision, created_at, updated_at)
        values ($1, $2, $3, 'Cross workspace', '{}', $4, 1, now(), now())`,
          [randomUUID(), randomUUID(), documentId, CURRENT_CONTENT_SCHEMA_VERSION],
        ),
      ).rejects.toMatchObject({ code: '23503' });
      const ledgerBefore = (await target.query('select hash, created_at from drizzle.__drizzle_migrations order by id'))
        .rows;
      await migrate(db, { migrationsFolder });
      expect(
        (await target.query('select hash, created_at from drizzle.__drizzle_migrations order by id')).rows,
      ).toEqual(ledgerBefore);
      expect((await target.query('select title from documents where id = $1', [documentId])).rows).toEqual([
        { title: 'Architecture' },
      ]);
    } finally {
      if (connected) await target.end();
      if (created) await admin.query(`DROP DATABASE "${databaseName}"`);
      await admin.end();
    }
  });
});
