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
import { DrizzleAgentStore } from '../../../../../src/modules/agent/infrastructure/drizzle-agent-store';

it('backfills only proven business producers while retaining history, source context and renamed ordinary chats', async () => {
  const url = requireIntegrationDatabaseUrl();
  const admin = new Client({ connectionString: url });
  const databaseName = `conversation_purpose_${randomUUID().replaceAll('-', '')}`;
  const targetUrl = new URL(url);
  targetUrl.pathname = `/${databaseName}`;
  const folder = await mkdtemp(join(tmpdir(), 'conversation-purpose-migration-'));
  const migrationsFolder = fileURLToPath(new URL('../../../../../src/db/migrations/', import.meta.url));
  const client = createDatabaseClient(targetUrl.href);
  const legacy = new Client({ connectionString: targetUrl.href });
  let created = false;
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    created = true;
    const journal = JSON.parse(await readFile(join(migrationsFolder, 'meta/_journal.json'), 'utf8')) as {
      entries: { idx: number; tag: string }[];
    };
    journal.entries = journal.entries.filter(entry => entry.idx <= 24);
    await mkdir(join(folder, 'meta'));
    await writeFile(join(folder, 'meta/_journal.json'), JSON.stringify(journal));
    for (const entry of journal.entries)
      await cp(join(migrationsFolder, `${entry.tag}.sql`), join(folder, `${entry.tag}.sql`));
    await migrate(client.db, { migrationsFolder: folder });
    await legacy.connect();
    const actor = await seedWorkspaceOwner(client.db, { member: true });
    // Read the authoritative producer prompt: changing it requires explicitly revisiting legacy migration evidence.
    const source = await readFile(
      fileURLToPath(new URL('../../../../../../web/src/features/blog/blog-metadata-assistant.ts', import.meta.url)),
      'utf8',
    );
    const prompt = source.match(/const prompt = `([\s\S]*?)`;/)![1]!;
    const cases = [
      { title: '博客发布信息 · 原稿', text: prompt, draft: true, purpose: 'blog_metadata' },
      { title: '用户已重命名', text: prompt, draft: true, purpose: 'chat' },
      { title: '博客发布信息 · 普通 JSON', text: '{"title":"JSON"}', draft: true, purpose: 'chat' },
      { title: '博客发布信息 · 缺少草稿', text: prompt, draft: false, purpose: 'chat' },
      { title: '博客发布信息 · 后续提示', text: '首条普通消息', draft: true, later: prompt, purpose: 'chat' },
      { title: '博客发布信息 · 相近提示', text: `${prompt}\n`, draft: true, purpose: 'chat' },
      { title: '已重命名收集任务', text: '原始资料', draft: true, capture: true, purpose: 'capture_enrichment' },
      { title: '另一个收集任务', text: '原始资料', draft: true, toolScope: true, purpose: 'capture_enrichment' },
    ];
    const ids: string[] = [];
    for (const item of cases) {
      const id = randomUUID(),
        runId = randomUUID();
      ids.push(id);
      await legacy.query(
        'INSERT INTO agent_conversations(id,workspace_id,user_id,title,created_at,updated_at) VALUES($1,$2,$3,$4,now(),now())',
        [id, actor.workspaceId, actor.userId, item.title],
      );
      await legacy.query(
        `INSERT INTO agent_runs(id,task_id,conversation_id,sequence,client_operation_id,session_id,status,model_id,network_enabled,trace_id,created_at,lease_owner,lease_expires_at,fencing_token,model_requests,tool_calls,tool_scope) VALUES($1,$2,$3,1,$4,$5,'completed','test',false,$6,now(),'test',now(),1,0,0,$7)`,
        [
          runId,
          randomUUID(),
          id,
          randomUUID(),
          randomUUID(),
          randomUUID(),
          item.toolScope ? 'capture_enrichment' : null,
        ],
      );
      const texts = [item.text, ...(item.later ? [item.later] : [])];
      for (const [sequence, text] of texts.entries()) {
        const messageId = randomUUID();
        await legacy.query(
          "INSERT INTO agent_messages(id,conversation_id,run_id,sequence,role,text,created_at) VALUES($1,$2,$3,$4,'user',$5,now())",
          [messageId, id, runId, sequence + 1, text],
        );
        if (item.draft)
          await legacy.query(
            'INSERT INTO agent_message_contexts(conversation_id,message_id,sequence,payload) VALUES($1,$2,0,$3)',
            [
              id,
              messageId,
              JSON.stringify({
                kind: 'draft',
                documentId: randomUUID(),
                baseRevision: 7,
                content: { type: 'doc', content: [] },
              }),
            ],
          );
      }
      if (item.capture) {
        const captureId = randomUUID();
        await legacy.query(
          "INSERT INTO captures(id,workspace_id,actor_id,client_operation_id,request_hash,create_response,preview_status,revision,kind,raw_text,source,created_at,updated_at) VALUES($1,$2,$3,$4,'test','{}','unavailable',1,'note','原始资料','web',now(),now())",
          [captureId, actor.workspaceId, actor.userId, randomUUID()],
        );
        await legacy.query(
          "INSERT INTO capture_enrichments(capture_id,workspace_id,operation_id,session_id,status,conversation_id,available_at,created_at,updated_at) VALUES($1,$2,$3,$4,'ready',$5,now(),now(),now())",
          [captureId, actor.workspaceId, randomUUID(), randomUUID(), id],
        );
      }
    }
    const immutable = async () =>
      (
        await legacy.query(
          `SELECT jsonb_build_object('messages',(SELECT jsonb_agg(m ORDER BY id) FROM agent_messages m),'contexts',(SELECT jsonb_agg(c ORDER BY message_id,sequence) FROM agent_message_contexts c),'runs',(SELECT jsonb_agg(r ORDER BY id) FROM agent_runs r),'enrichments',(SELECT jsonb_agg(e ORDER BY capture_id) FROM capture_enrichments e)) AS snapshot`,
        )
      ).rows;
    const before = await immutable();
    await migrate(client.db, { migrationsFolder });
    await migrate(client.db, { migrationsFolder });
    const store = new DrizzleAgentStore(client.db);
    for (const [index, id] of ids.entries())
      expect((await store.read(actor, id)).conversation.purpose).toBe(cases[index]!.purpose);
    expect(await immutable()).toEqual(before);
    await expect(legacy.query('UPDATE agent_conversations SET purpose=NULL WHERE id=$1', [ids[0]])).rejects.toThrow();
    await expect(
      legacy.query("UPDATE agent_conversations SET purpose='unknown' WHERE id=$1", [ids[0]]),
    ).rejects.toThrow();
  } finally {
    await legacy.end();
    await client.close();
    if (created) await admin.query(`DROP DATABASE "${databaseName}"`);
    await admin.end();
    await rm(folder, { recursive: true, force: true });
  }
});
