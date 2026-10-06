import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { CURRENT_CONTENT_SCHEMA_VERSION } from '@dontskb/editor';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { describe, expect, it } from 'vitest';

import { requireIntegrationDatabaseUrl } from '../../support/integration-database';

const databaseUrl = requireIntegrationDatabaseUrl();

describe('initial database schema', () => {
  it('boots an empty database with current constraints/search and safely reruns after a write', async () => {
    const migrationsUrl = new URL('../../../src/db/migrations/', import.meta.url);
    const migrationsFolder = fileURLToPath(migrationsUrl);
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
        'agent_pi_entries',
        'agent_pi_list_elements',
        'agent_pi_sessions',
        'agent_pi_usage',
        'agent_pi_values',
        'agent_proposals',
        'agent_run_steps',
        'agent_runs',
        'agent_task_artifacts',
        'agent_tasks',
        'asset_uploads',
        'assets',
        'auth_device_authorizations',
        'auth_refresh_tokens',
        'auth_sessions',
        'blog_asset_references',
        'blog_post_search',
        'blog_post_versions',
        'blog_posts',
        'blog_publication_operations',
        'blog_publication_previews',
        'blog_sites',
        'capture_asset_references',
        'capture_document_links',
        'capture_document_previews',
        'capture_preview_jobs',
        'capture_workflow_operations',
        'captures',
        'document_asset_references',
        'document_change_asset_references',
        'document_changes',
        'document_creation_operations',
        'document_links',
        'document_navigation',
        'document_search',
        'document_tags',
        'document_version_asset_references',
        'document_versions',
        'documents',
        'session',
        'tags',
        'user',
        'user_preferences',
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
      ).rejects.toMatchObject({ code: '23502' });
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
      const actorId = randomUUID();
      const captureWorkspaceId = randomUUID();
      const otherWorkspaceId = randomUUID();
      const captureId = randomUUID();
      const otherAssetId = randomUUID();
      const clientOperationId = randomUUID();
      await target.query(
        `insert into "user" (id, name, email) values ($1, 'Capture actor', 'capture-actor@example.com')`,
        [actorId],
      );
      await target.query(
        `insert into workspaces (id, name, created_at, updated_at)
        values ($1, 'Capture workspace', now(), now()), ($2, 'Other workspace', now(), now())`,
        [captureWorkspaceId, otherWorkspaceId],
      );
      await target.query(
        `insert into assets (id, workspace_id, uploaded_by, filename, mime_type, size, sha256, storage_key, created_at)
        values ($1, $2, $3, 'other.png', 'image/png', 1, 'hash', 'other-asset-key', now())`,
        [otherAssetId, otherWorkspaceId, actorId],
      );
      await target.query(
        `insert into captures (
          id, workspace_id, actor_id, client_operation_id, request_hash, create_response, kind, source,
          raw_text, preview_status, revision, created_at, updated_at
        ) values ($1, $2, $3, $4, 'request-hash', jsonb_build_object('captureId', $1::uuid::text, 'revision', 1, 'previewStatus', 'ready', 'duplicateUrl', false, 'webPath', '/captures/' || $1::uuid::text), 'note', 'web', 'Capture text', 'pending', 1, now(), now())`,
        [captureId, captureWorkspaceId, actorId, clientOperationId],
      );
      await expect(
        target.query(
          `insert into capture_asset_references (capture_id, workspace_id, asset_id, role, created_at)
          values ($1, $2, $3, 'content', now())`,
          [captureId, captureWorkspaceId, otherAssetId],
        ),
      ).rejects.toMatchObject({ code: '23503' });
      await expect(
        target.query(
          `insert into captures (
            id, workspace_id, actor_id, client_operation_id, request_hash, create_response, kind, source,
            raw_text, preview_image_asset_id, preview_status, revision, created_at, updated_at
          ) values ($1, $2, $3, $4, 'preview-request-hash', jsonb_build_object('captureId', $1::uuid::text, 'revision', 1, 'previewStatus', 'ready', 'duplicateUrl', false, 'webPath', '/captures/' || $1::uuid::text), 'note', 'web', 'Preview', $5, 'pending', 1, now(), now())`,
          [randomUUID(), captureWorkspaceId, actorId, randomUUID(), otherAssetId],
        ),
      ).rejects.toMatchObject({ code: '23503' });
      await expect(
        target.query(
          `insert into captures (
            id, workspace_id, actor_id, client_operation_id, request_hash, create_response, kind, source,
            raw_text, preview_status, revision, created_at, updated_at
          ) values ($1, $2, $3, $4, 'different-request-hash', jsonb_build_object('captureId', $1::uuid::text, 'revision', 1, 'previewStatus', 'ready', 'duplicateUrl', false, 'webPath', '/captures/' || $1::uuid::text), 'note', 'web', 'Retry', 'pending', 1, now(), now())`,
          [randomUUID(), captureWorkspaceId, actorId, clientOperationId],
        ),
      ).rejects.toMatchObject({ code: '23505' });
      await expect(
        target.query('update captures set create_response = null where id = $1', [captureId]),
      ).rejects.toMatchObject({ code: '23502' });
      for (const [column, value] of [
        ['kind', 'invalid'],
        ['source', 'invalid'],
        ['preview_status', 'invalid'],
        ['revision', 0],
      ] as const) {
        await expect(
          target.query(`update captures set ${column} = $2 where id = $1`, [captureId, value]),
        ).rejects.toMatchObject({ code: '23514' });
      }
      const ownAssetId = randomUUID();
      await target.query(
        `insert into assets (id, workspace_id, uploaded_by, filename, mime_type, size, sha256, storage_key, created_at) values ($1, $2, $3, 'own.png', 'image/png', 1, 'hash', 'own-asset-key', now())`,
        [ownAssetId, captureWorkspaceId, actorId],
      );
      await expect(
        target.query(
          `insert into capture_asset_references (capture_id, workspace_id, asset_id, role, created_at) values ($1, $2, $3, 'invalid', now())`,
          [captureId, captureWorkspaceId, ownAssetId],
        ),
      ).rejects.toMatchObject({ code: '23514' });
      await expect(
        target.query(
          `insert into capture_document_links (capture_id, workspace_id, document_id, created_at) values ($1, $2, $3, now())`,
          [captureId, captureWorkspaceId, documentId],
        ),
      ).rejects.toMatchObject({ code: '23503' });
      await expect(
        target.query(
          `insert into capture_preview_jobs (capture_id, workspace_id, source_revision, status, available_at, created_at, updated_at) values ($1, $2, 1, 'pending', now(), now(), now())`,
          [captureId, otherWorkspaceId],
        ),
      ).rejects.toMatchObject({ code: '23503' });
      for (const [status, attempts] of [
        ['invalid', 0],
        ['pending', -1],
      ] as const) {
        await expect(
          target.query(
            `insert into capture_preview_jobs (capture_id, workspace_id, source_revision, status, attempts, available_at, created_at, updated_at) values ($1, $2, 1, $3, $4, now(), now(), now())`,
            [captureId, captureWorkspaceId, status, attempts],
          ),
        ).rejects.toMatchObject({ code: '23514' });
      }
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
