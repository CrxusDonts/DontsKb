import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { expect, it } from 'vitest';
import { requireIntegrationDatabaseUrl } from '../support/integration-database';

it('upgrades populated pre-Harness runs without discarding their messages', async () => {
  const admin = new Pool({ connectionString: requireIntegrationDatabaseUrl() });
  const database = `agent_upgrade_${randomUUID().replaceAll('-', '')}`;
  const folder = await mkdtemp(join(tmpdir(), 'agent-upgrade-migrations-'));
  let pool: Pool | undefined;
  let created = false;
  try {
    await admin.query(`CREATE DATABASE "${database}"`);
    created = true;
    const url = new URL(requireIntegrationDatabaseUrl());
    url.pathname = `/${database}`;
    pool = new Pool({ connectionString: url.toString() });
    const db = drizzle(pool);
    const source = new URL('../../src/db/migrations/', import.meta.url);
    await cp(source, folder, { recursive: true });
    const journalPath = join(folder, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8'));
    await writeFile(
      journalPath,
      JSON.stringify({ ...journal, entries: journal.entries.filter((entry: { idx: number }) => entry.idx < 14) }),
    );
    await migrate(db, { migrationsFolder: folder });
    // Only the existing parent tables and legacy columns participate in this fixture.
    const owner = randomUUID();
    const workspace = randomUUID();
    const conversation = randomUUID();
    const run = randomUUID();
    const message = randomUUID();
    await pool.query(
      'INSERT INTO "user" (id,name,email,email_verified,created_at,updated_at) VALUES ($1,$2,$3,false,now(),now())',
      [owner, 'Upgrade fixture', `${owner}@example.test`],
    );
    await pool.query('INSERT INTO workspaces (id,name,created_at,updated_at) VALUES ($1,$2,now(),now())', [
      workspace,
      'Upgrade fixture',
    ]);
    await pool.query('INSERT INTO workspace_members (workspace_id,user_id,created_at) VALUES ($1,$2,now())', [
      workspace,
      owner,
    ]);
    await pool.query(
      'INSERT INTO agent_conversations (id,workspace_id,user_id,title,created_at,updated_at) VALUES ($1,$2,$3,$4,now(),now())',
      [conversation, workspace, owner, 'Legacy conversation'],
    );
    await pool.query(
      `INSERT INTO agent_runs (id,conversation_id,sequence,client_operation_id,session_id,status,model_id,network_enabled,trace_id,created_at,lease_owner,lease_expires_at,fencing_token)
      VALUES ($1,$2,1,$3,$4,'completed','fixture',false,'fixture',now(),'fixture',now(),1)`,
      [run, conversation, randomUUID(), randomUUID()],
    );
    await pool.query(
      'INSERT INTO agent_messages (id,conversation_id,run_id,role,text,sequence,created_at) VALUES ($1,$2,$3,$4,$5,1,now())',
      [message, conversation, run, 'user', 'Preserve this history'],
    );
    await writeFile(journalPath, JSON.stringify(journal));
    await migrate(db, { migrationsFolder: folder });
    expect(
      (await pool.query('SELECT task_id,model_requests,tool_calls FROM agent_runs WHERE id=$1', [run])).rows,
    ).toEqual([{ task_id: run, model_requests: 0, tool_calls: 0 }]);
    expect((await pool.query('SELECT text FROM agent_messages WHERE id=$1', [message])).rows).toEqual([
      { text: 'Preserve this history' },
    ]);
    expect(
      (
        await pool.query(
          "SELECT column_name FROM information_schema.columns WHERE table_name='agent_runs' AND column_name IN ('task_id','model_requests','tool_calls') AND is_nullable='NO'",
        )
      ).rowCount,
    ).toBe(3);
    await migrate(db, { migrationsFolder: folder });
  } finally {
    await pool?.end();
    // This test alone created this unique database; never touch the supplied test database.
    if (created) await admin.query(`DROP DATABASE "${database}"`);
    await admin.end();
    await rm(folder, { recursive: true, force: true });
  }
}, 30_000);
