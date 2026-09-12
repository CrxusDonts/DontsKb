#!/usr/bin/env node

import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  assertAssetDestinationEmpty,
  assertDatabaseEmpty,
  hashFile,
  pgTool,
  postgresEnvironment,
  runProcess,
} from './backup-format.mjs';
import { createBackup } from './backup.mjs';
import { restoreBackup } from './restore.mjs';

const IDS = {
  user: '10000000-0000-4000-8000-000000000001',
  workspace: '20000000-0000-4000-8000-000000000001',
  sourceDocument: '30000000-0000-4000-8000-000000000001',
  targetDocument: '30000000-0000-4000-8000-000000000002',
  asset: '40000000-0000-4000-8000-000000000001',
  storageKey:
    'workspaces/20000000-0000-4000-8000-000000000001/assets/2026/09/05/40000000-0000-4000-8000-000000000001/original.txt',
  tag: '60000000-0000-4000-8000-000000000001',
  initialVersion: '70000000-0000-4000-8000-000000000001',
  checkpointVersion: '70000000-0000-4000-8000-000000000002',
};

const SOURCE_CONTENT = JSON.stringify({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      attrs: { blockId: 'smoke-link' },
      content: [
        {
          type: 'internalLink',
          attrs: {
            targetDocumentId: IDS.targetDocument,
            targetBlockId: null,
            label: 'Restore target',
          },
        },
      ],
    },
    {
      type: 'attachment',
      attrs: {
        blockId: 'smoke-asset',
        assetId: IDS.asset,
        filename: 'recovery.txt',
        mimeType: 'text/plain',
        size: 29,
      },
    },
  ],
});

const TARGET_CONTENT = JSON.stringify({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      attrs: { blockId: 'target-block' },
      content: [{ type: 'text', text: 'Restore target body' }],
    },
  ],
});

const INITIAL_CONTENT = JSON.stringify({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      attrs: { blockId: 'draft-block' },
      content: [{ type: 'text', text: 'Initial operations draft' }],
    },
  ],
});

const SNAPSHOT_QUERY = `
SELECT jsonb_build_object(
  'documents', (SELECT coalesce(jsonb_agg(to_jsonb(rows) ORDER BY rows.id), '[]'::jsonb) FROM (
    SELECT id, title, parent_id, sort_order, content, content_schema_version, revision, status
    FROM documents
  ) AS rows),
  'links', (SELECT coalesce(jsonb_agg(to_jsonb(rows) ORDER BY rows.source_document_id), '[]'::jsonb) FROM (
    SELECT workspace_id, source_document_id, source_block_id, target_document_id, target_block_id
    FROM document_links
  ) AS rows),
  'tags', (SELECT coalesce(jsonb_agg(to_jsonb(rows) ORDER BY rows.id), '[]'::jsonb) FROM (
    SELECT id, workspace_id, name, normalized_name FROM tags
  ) AS rows),
  'documentTags', (SELECT coalesce(jsonb_agg(to_jsonb(rows) ORDER BY rows.document_id, rows.tag_id), '[]'::jsonb) FROM (
    SELECT document_id, tag_id FROM document_tags
  ) AS rows),
  'search', (SELECT coalesce(jsonb_agg(to_jsonb(rows) ORDER BY rows.document_id), '[]'::jsonb) FROM (
    SELECT document_id, workspace_id, title, body_text, blocks FROM document_search
  ) AS rows),
  'assets', (SELECT coalesce(jsonb_agg(to_jsonb(rows) ORDER BY rows.id), '[]'::jsonb) FROM (
    SELECT id, workspace_id, uploaded_by, filename, mime_type, size, sha256, storage_key, status
    FROM assets
  ) AS rows),
  'assetReferences', (SELECT coalesce(jsonb_agg(to_jsonb(rows) ORDER BY rows.document_id, rows.block_id), '[]'::jsonb) FROM (
    SELECT workspace_id, document_id, block_id, asset_id FROM document_asset_references
  ) AS rows),
  'versions', (SELECT coalesce(jsonb_agg(to_jsonb(rows) ORDER BY rows.revision), '[]'::jsonb) FROM (
    SELECT id, workspace_id, document_id, revision, content_schema_version, title, content, actor_id, source, reason, summary
    FROM document_versions
  ) AS rows)
)::text
`.trim();

function requiredEnvironment(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

async function query(databaseUrl, pgBinDirectory, sql) {
  const connection = postgresEnvironment(databaseUrl);
  const { stdout } = await runProcess(
    pgTool('psql', pgBinDirectory),
    ['--no-psqlrc', '--no-align', '--tuples-only', '--command', sql],
    {
      env: connection.environment,
      sensitiveValues: connection.sensitiveValues,
    },
  );
  return stdout.trim();
}

function seedSql(assetSha256, assetSize) {
  return `
BEGIN;
INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
VALUES ('${IDS.user}', 'Backup smoke owner', 'backup-smoke@example.test', true, '2026-09-05T01:00:00Z', '2026-09-05T01:00:00Z');
INSERT INTO workspaces (id, name, created_at, updated_at)
VALUES ('${IDS.workspace}', 'Backup smoke workspace', '2026-09-05T01:00:00Z', '2026-09-05T01:00:00Z');
INSERT INTO workspace_members (workspace_id, user_id, created_at)
VALUES ('${IDS.workspace}', '${IDS.user}', '2026-09-05T01:00:00Z');
INSERT INTO documents (id, workspace_id, title, parent_id, sort_order, content, content_schema_version, revision, status, created_at, updated_at)
VALUES
  ('${IDS.sourceDocument}', '${IDS.workspace}', 'Operations source', null, 'a0', $json$${SOURCE_CONTENT}$json$::jsonb, 1, 2, 'active', '2026-09-05T01:01:00Z', '2026-09-05T01:03:00Z'),
  ('${IDS.targetDocument}', '${IDS.workspace}', 'Restore target', null, 'a1', $json$${TARGET_CONTENT}$json$::jsonb, 1, 1, 'active', '2026-09-05T01:01:00Z', '2026-09-05T01:01:00Z');
INSERT INTO document_links (workspace_id, source_document_id, source_block_id, target_document_id, target_block_id, created_at)
VALUES ('${IDS.workspace}', '${IDS.sourceDocument}', 'smoke-link', '${IDS.targetDocument}', null, '2026-09-05T01:03:00Z');
INSERT INTO tags (id, workspace_id, name, normalized_name, created_at)
VALUES ('${IDS.tag}', '${IDS.workspace}', 'Recovery', 'recovery', '2026-09-05T01:02:00Z');
INSERT INTO document_tags (document_id, tag_id)
VALUES ('${IDS.sourceDocument}', '${IDS.tag}');
INSERT INTO document_search (document_id, workspace_id, title, body_text, blocks, updated_at)
VALUES
  ('${IDS.sourceDocument}', '${IDS.workspace}', 'Operations source', 'Restore target recovery.txt', '[{"blockId":"smoke-link","text":"Restore target"},{"blockId":"smoke-asset","text":"recovery.txt"}]'::jsonb, '2026-09-05T01:03:00Z'),
  ('${IDS.targetDocument}', '${IDS.workspace}', 'Restore target', 'Restore target body', '[{"blockId":"target-block","text":"Restore target body"}]'::jsonb, '2026-09-05T01:01:00Z');
INSERT INTO assets (id, workspace_id, uploaded_by, filename, mime_type, size, sha256, storage_key, status, created_at)
VALUES ('${IDS.asset}', '${IDS.workspace}', '${IDS.user}', 'recovery.txt', 'text/plain', ${assetSize}, '${assetSha256}', '${IDS.storageKey}', 'active', '2026-09-05T01:02:00Z');
INSERT INTO document_asset_references (workspace_id, document_id, block_id, asset_id, created_at)
VALUES ('${IDS.workspace}', '${IDS.sourceDocument}', 'smoke-asset', '${IDS.asset}', '2026-09-05T01:03:00Z');
INSERT INTO document_versions (id, workspace_id, document_id, revision, content_schema_version, title, content, actor_id, source, reason, summary, created_at)
VALUES
  ('${IDS.initialVersion}', '${IDS.workspace}', '${IDS.sourceDocument}', 1, 1, 'Operations draft', $json$${INITIAL_CONTENT}$json$::jsonb, '${IDS.user}', 'web', 'initial', 'Operations draft', '2026-09-05T01:01:00Z'),
  ('${IDS.checkpointVersion}', '${IDS.workspace}', '${IDS.sourceDocument}', 2, 1, 'Operations source', $json$${SOURCE_CONTENT}$json$::jsonb, '${IDS.user}', 'web', 'checkpoint', 'Operations source', '2026-09-05T01:03:00Z');
COMMIT;
`.trim();
}

async function snapshot(databaseUrl, pgBinDirectory) {
  return JSON.parse(await query(databaseUrl, pgBinDirectory, SNAPSHOT_QUERY));
}

async function main() {
  const sourceDatabaseUrl = requiredEnvironment('SMOKE_SOURCE_DATABASE_URL');
  const destinationDatabaseUrl = requiredEnvironment('SMOKE_DESTINATION_DATABASE_URL');
  const sourceAssetPath = path.resolve(requiredEnvironment('SMOKE_SOURCE_ASSET_STORAGE_PATH'));
  const destinationAssetPath = path.resolve(requiredEnvironment('SMOKE_DESTINATION_ASSET_STORAGE_PATH'));
  const backupPath = path.resolve(requiredEnvironment('SMOKE_BACKUP_PATH'));
  const pgBinDirectory = process.env.PG_BIN_DIR;

  await assertDatabaseEmpty({ databaseUrl: destinationDatabaseUrl, pgBinDirectory });
  await assertAssetDestinationEmpty(sourceAssetPath);
  await assertAssetDestinationEmpty(destinationAssetPath);

  const existingRows = Number(
    await query(
      sourceDatabaseUrl,
      pgBinDirectory,
      `
    SELECT (SELECT count(*) FROM "user")
      + (SELECT count(*) FROM workspaces)
      + (SELECT count(*) FROM documents)
      + (SELECT count(*) FROM assets)
      + (SELECT count(*) FROM document_versions)
  `,
    ),
  );
  if (existingRows !== 0) {
    throw new Error('The smoke source database must contain migrations only and no user data.');
  }

  await mkdir(sourceAssetPath, { recursive: true });
  const sourceAsset = path.join(sourceAssetPath, IDS.storageKey);
  await mkdir(path.dirname(sourceAsset), { recursive: true });
  await writeFile(sourceAsset, 'DontsKb backup restore asset\n', { flag: 'wx' });
  const assetSha256 = await hashFile(sourceAsset);
  const assetSize = (await readFile(sourceAsset)).byteLength;
  await query(sourceDatabaseUrl, pgBinDirectory, seedSql(assetSha256, assetSize));
  const sourceSnapshot = await snapshot(sourceDatabaseUrl, pgBinDirectory);

  const manifest = await createBackup({
    outputDirectory: backupPath,
    databaseUrl: sourceDatabaseUrl,
    assetStoragePath: sourceAssetPath,
    pgBinDirectory,
    createdAt: new Date('2026-09-05T01:10:00.000Z'),
  });
  await restoreBackup({
    inputDirectory: backupPath,
    databaseUrl: destinationDatabaseUrl,
    assetStoragePath: destinationAssetPath,
    pgBinDirectory,
  });

  const destinationSnapshot = await snapshot(destinationDatabaseUrl, pgBinDirectory);
  assert.deepEqual(destinationSnapshot, sourceSnapshot);
  assert.equal(destinationSnapshot.documents.length, 2);
  assert.equal(destinationSnapshot.links[0].target_document_id, IDS.targetDocument);
  assert.equal(destinationSnapshot.documentTags[0].tag_id, IDS.tag);
  assert.deepEqual(
    destinationSnapshot.search.map(row => row.body_text),
    ['Restore target recovery.txt', 'Restore target body'],
  );
  assert.equal(destinationSnapshot.assets[0].sha256, assetSha256);
  assert.equal(destinationSnapshot.assetReferences[0].asset_id, IDS.asset);
  assert.deepEqual(
    destinationSnapshot.versions.map(version => [version.revision, version.reason]),
    [
      [1, 'initial'],
      [2, 'checkpoint'],
    ],
  );
  assert.equal(await hashFile(path.join(destinationAssetPath, IDS.storageKey)), assetSha256);
  assert.ok(manifest.files.some(file => file.path === `assets/${IDS.storageKey}` && file.sha256 === assetSha256));
  assert.ok(manifest.files.some(file => file.path === 'database.dump'));

  await assert.rejects(
    restoreBackup({
      inputDirectory: backupPath,
      databaseUrl: destinationDatabaseUrl,
      assetStoragePath: destinationAssetPath,
      pgBinDirectory,
    }),
    /empty/i,
  );

  const sourceConnection = postgresEnvironment(sourceDatabaseUrl);
  const destinationConnection = postgresEnvironment(destinationDatabaseUrl);
  process.stdout.write(
    `${JSON.stringify(
      {
        sourceDatabase: sourceConnection.databaseName,
        destinationDatabase: destinationConnection.databaseName,
        backupPath,
        sourceAssetPath,
        destinationAssetPath,
        migrations: manifest.migrations.length,
        files: manifest.files.length,
        documents: destinationSnapshot.documents.length,
        links: destinationSnapshot.links.length,
        tags: destinationSnapshot.tags.length,
        searchRows: destinationSnapshot.search.length,
        assets: destinationSnapshot.assets.length,
        assetReferences: destinationSnapshot.assetReferences.length,
        versions: destinationSnapshot.versions.length,
        assetSha256,
        nonemptyRestoreRefused: true,
      },
      null,
      2,
    )}\n`,
  );
}

main().catch(error => {
  process.stderr.write(`Restore smoke failed: ${error.message}\n`);
  process.exitCode = 1;
});
