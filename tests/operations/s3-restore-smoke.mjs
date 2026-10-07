// Explicit isolated PostgreSQL + S3 smoke; never creates, resets or deletes a database.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createBackup } from '../../scripts/backup.mjs';
import { restoreBackup } from '../../scripts/restore.mjs';
import { assertDatabaseEmpty, readActiveAssets, queryPostgres, runProcess } from '../../scripts/backup-format.mjs';
import { openArchiveStorage } from '../../scripts/s3-operations.mjs';

const required = key => {
  if (!process.env[key]) throw new Error(`${key} is required.`);
  return process.env[key];
};
const sourceUrl = required('SMOKE_SOURCE_DATABASE_URL');
const destinationUrl = required('SMOKE_DESTINATION_DATABASE_URL');
const backupPath = required('SMOKE_BACKUP_PATH');
const cleanupScript = required('SMOKE_CLEANUP_SCRIPT');
if (sourceUrl === destinationUrl) throw new Error('Smoke databases must be distinct.');
const environment = process.env;
if (environment.S3_BUCKET === environment.RESTORE_S3_BUCKET && environment.S3_PREFIX === environment.RESTORE_S3_PREFIX)
  throw new Error('Smoke prefixes must be distinct.');
const source = await openArchiveStorage(environment);
const destination = await openArchiveStorage(environment, { restore: true });
if (!source || !destination) throw new Error('Smoke requires explicit source and destination S3 drivers.');
const partial = await openArchiveStorage(
  { ...environment, RESTORE_S3_PREFIX: `${required('RESTORE_S3_PREFIX').replace(/\/$/, '')}-partial` },
  { restore: true },
);
const query = async (databaseUrl, sql) => (await queryPostgres({ databaseUrl, query: sql })).stdout.trim();
const key = n => `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const user = '10000000-0000-4000-8000-000000000001';
const workspace = '20000000-0000-4000-8000-000000000001';
const document = '30000000-0000-4000-8000-000000000001';
const storageKey = n => `workspaces/${workspace}/assets/2026/09/07/${key(n)}/original.txt`;
const payloads = [Buffer.from('active current bytes\n'), Buffer.from('history-only immutable bytes\n')];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const content = n =>
  JSON.stringify({
    type: 'doc',
    content: [
      {
        type: 'attachment',
        attrs: {
          blockId: `attachment-${n}`,
          assetId: key(n),
          filename: 'recovery.txt',
          mimeType: 'text/plain',
          size: payloads[n - 1].length,
        },
      },
    ],
  });
const snapshot = db =>
  query(
    db,
    `SELECT jsonb_build_object(
  'assets', (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM assets a),
  'documents', (SELECT jsonb_agg(to_jsonb(d) ORDER BY d.id) FROM documents d),
  'versions', (SELECT jsonb_agg(to_jsonb(v) ORDER BY v.id) FROM document_versions v),
  'intents', (SELECT jsonb_agg(to_jsonb(u) ORDER BY u.id) FROM asset_uploads u))::text`,
  );
const cleanup = async args =>
  runProcess(process.execPath, [cleanupScript, ...args], { env: { ...environment, DATABASE_URL: sourceUrl } });
try {
  await assertDatabaseEmpty({ databaseUrl: destinationUrl });
  await source.assertEmpty();
  await destination.assertEmpty();
  await partial.assertEmpty();
  assert.equal(
    await query(sourceUrl, 'SELECT count(*) FROM "user"'),
    '0',
    'Source must be migrated and contain no user data.',
  );
  const active = payloads
    .map(
      (bytes, i) =>
        `('${key(i + 1)}','${workspace}','${user}','recovery.txt','text/plain',${bytes.length},'${hash(bytes)}','${storageKey(i + 1)}','active',now())`,
    )
    .join(',');
  await query(
    sourceUrl,
    `BEGIN;
    INSERT INTO "user" (id,name,email,email_verified,created_at,updated_at) VALUES ('${user}','Smoke owner','r2-ops@example.test',true,now(),now());
    INSERT INTO workspaces (id,name,created_at,updated_at) VALUES ('${workspace}','Smoke workspace',now(),now());
    INSERT INTO workspace_members (workspace_id,user_id,created_at) VALUES ('${workspace}','${user}',now());
    INSERT INTO assets (id,workspace_id,uploaded_by,filename,mime_type,size,sha256,storage_key,status,created_at) VALUES ${active};
    INSERT INTO documents (id,workspace_id,title,sort_order,content,content_schema_version,revision,status,created_at,updated_at)
      VALUES ('${document}','${workspace}','Recovery','a0',$json$${content(1)}$json$::jsonb,1,2,'active',now(),now());
    INSERT INTO document_asset_references (workspace_id,document_id,block_id,asset_id,created_at)
      VALUES ('${workspace}','${document}','attachment-1','${key(1)}',now());
    INSERT INTO document_versions (id,workspace_id,document_id,revision,content_schema_version,title,content,actor_id,source,reason,summary,created_at)
      VALUES ('70000000-0000-4000-8000-000000000001','${workspace}','${document}',1,1,'History',$json$${content(2)}$json$::jsonb,'${user}','web','initial','History only attachment',now());
    INSERT INTO asset_uploads (id,workspace_id,uploaded_by,storage_key,filename,mime_type,expected_size,created_at,expires_at,status) VALUES
      ('${key(3)}','${workspace}','${user}','${storageKey(3)}','expired.txt','text/plain',7,now()-interval '20 minutes',now()-interval '2 minutes','pending'),
      ('${key(4)}','${workspace}','${user}','${storageKey(4)}','grace.txt','text/plain',7,now(),now()-interval '10 seconds','pending'),
      ('${key(5)}','${workspace}','${user}','${storageKey(5)}','future.txt','text/plain',7,now(),now()+interval '1 hour','pending'),
      ('${key(1)}','${workspace}','${user}','${storageKey(1)}','active.txt','text/plain',${payloads[0].length},now(),now()-interval '1 hour','completed');
    COMMIT;`,
  );
  for (let i = 0; i < 2; i++) await source.put(storageKey(i + 1), payloads[i]);
  await assert.rejects(source.put(storageKey(1), Buffer.from('overwrite')), /S3 archive operation failed/);
  assert.equal(hash(await source.read(storageKey(1))), hash(payloads[0]));
  for (const n of [3, 4, 5, 6]) await source.put(storageKey(n), Buffer.from('pending'));
  const before = await snapshot(sourceUrl);
  assert.match((await cleanup([])).stdout, /dry-run: 1 candidates/);
  assert.equal(await snapshot(sourceUrl), before, 'Dry-run must not mutate DB rows.');
  assert.equal(Buffer.from(await source.read(storageKey(3))).toString(), 'pending');
  const { Pool } = createRequire(import.meta.url)('pg');
  const pool = new Pool({ connectionString: sourceUrl });
  const lock = await pool.connect();
  try {
    await lock.query('BEGIN');
    await lock.query('SELECT id FROM asset_uploads WHERE id=$1 FOR UPDATE', [key(3)]);
    assert.match((await cleanup(['--execute'])).stdout, /execute: 0 processed, 0 failed/);
    assert.equal(Buffer.from(await source.read(storageKey(3))).toString(), 'pending');
    await lock.query('COMMIT');
  } finally {
    lock.release();
    await pool.end();
  }
  assert.match((await cleanup(['--execute'])).stdout, /execute: 1 processed, 0 failed/);
  assert.match((await cleanup(['--execute'])).stdout, /execute: 0 processed, 0 failed/);
  await assert.rejects(source.read(storageKey(3)), /S3 archive operation failed/);
  for (const n of [4, 5, 6]) assert.equal(Buffer.from(await source.read(storageKey(n))).toString(), 'pending');
  const expectedSnapshot = await snapshot(sourceUrl);
  const manifest = await createBackup({ outputDirectory: backupPath, databaseUrl: sourceUrl, assetStorage: source });
  assert.deepEqual(
    manifest.files.filter(file => file.path.startsWith('assets/')).map(file => file.path),
    [`assets/${storageKey(1)}`, `assets/${storageKey(2)}`],
  );
  const args = { inputDirectory: backupPath, databaseUrl: destinationUrl, assetStorage: destination };
  await assert.rejects(restoreBackup({ ...args, assetStorage: source }), /empty/i);
  const archiveFile = path.join(backupPath, 'assets', storageKey(1));
  await writeFile(archiveFile, Buffer.alloc(payloads[0].length));
  await assert.rejects(restoreBackup(args), /checksum/i);
  await assertDatabaseEmpty({ databaseUrl: destinationUrl });
  await destination.assertEmpty();
  await writeFile(archiveFile, payloads[0]);
  let puts = 0;
  await assert.rejects(
    restoreBackup({
      ...args,
      assetStorage: {
        ...partial,
        async put(k, bytes) {
          if (++puts === 2) throw new Error('Injected partial failure.');
          await partial.put(k, bytes);
        },
      },
    }),
    /partial/,
  );
  assert.equal(hash(await partial.read(storageKey(1))), hash(payloads[0]));
  await assert.rejects(restoreBackup({ ...args, assetStorage: partial }), /empty/i);
  await assertDatabaseEmpty({ databaseUrl: destinationUrl });
  await restoreBackup(args);
  assert.equal(await snapshot(destinationUrl), expectedSnapshot);
  for (let i = 0; i < 2; i++) assert.equal(hash(await destination.read(storageKey(i + 1))), hash(payloads[i]));
  await assert.rejects(destination.read(storageKey(5)), /S3 archive operation failed/);
  assert.equal((await readActiveAssets({ databaseUrl: destinationUrl })).length, 2);
  await assert.rejects(restoreBackup(args), /empty/i);
  assert.equal(hash(await readFile(archiveFile)), hash(payloads[0]));
  process.stdout.write(
    'PASS: real PostgreSQL + S3 backup/restore, active and history-only bytes, excluded pending/unrelated objects, occupied target, checksum rejection, partial no-overwrite, pending recovery isolation, readonly preview, locked execution and idempotent exact-key cleanup.\n',
  );
} finally {
  source.close();
  destination.close();
  partial.close();
}
