import { randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import { projectAgentTaskProposalStatus } from '../../../../../src/modules/agent/application/agent-task-completion';
import type { AgentRun, AgentState } from '../../../../../src/modules/agent/domain/agent-state';
import { DrizzleAgentStore } from '../../../../../src/modules/agent/infrastructure/drizzle-agent-store';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

it('upgrades legacy continuation associations only and restores latest-run settlement', async () => {
  const url = requireIntegrationDatabaseUrl();
  const admin = new Client({ connectionString: url });
  const databaseName = `task_run_${randomUUID().replaceAll('-', '')}`;
  const targetUrl = new URL(url);
  targetUrl.pathname = `/${databaseName}`;
  const folder = await mkdtemp(join(tmpdir(), 'task-run-migration-'));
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
    journal.entries = journal.entries.filter(entry => entry.idx <= 22);
    await mkdir(join(folder, 'meta'));
    await writeFile(join(folder, 'meta/_journal.json'), JSON.stringify(journal));
    for (const entry of journal.entries)
      await cp(join(migrationsFolder, `${entry.tag}.sql`), join(folder, `${entry.tag}.sql`));
    await migrate(connection.db, { migrationsFolder: folder });
    await legacy.connect();
    const actor = await seedWorkspaceOwner(connection.db, { member: true });
    const store = new DrizzleAgentStore(connection.db);
    const expected = new Map<string, string>();
    const conversations: string[] = [];
    for (let c = 0; c < 2; c++) {
      const id = randomUUID();
      conversations.push(id);
      await legacy.query(
        'INSERT INTO agent_conversations(id,workspace_id,user_id,title,created_at,updated_at) VALUES($1,$2,$3,$4,now(),now())',
        [id, actor.workspaceId, actor.userId, 'Legacy continuation'],
      );
      // Seed the historical schema without reading newly added conversation columns.
      const empty: AgentState = {
        schemaVersion: 1,
        conversation: {
          id,
          title: 'Legacy continuation',
          archived: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        runs: [],
        messages: [],
        tasks: [],
        proposals: [],
        artifacts: [],
        sequence: 0,
      };
      const state = structuredClone(empty);
      for (let t = 0; t < 3; t++) {
        const taskId = randomUUID();
        const messageId = randomUUID();
        const time = new Date().toISOString();
        const r1: AgentRun = {
          id: randomUUID(),
          taskId,
          conversationId: id,
          clientOperationId: randomUUID(),
          sessionId: randomUUID(),
          status: 'interrupted',
          modelId: 'test',
          networkEnabled: false,
          traceId: randomUUID(),
          createdAt: time,
          leaseOwner: 'old',
          leaseExpiresAt: time,
          fencingToken: 1,
        };
        const r2: AgentRun = {
          ...r1,
          id: randomUUID(),
          clientOperationId: randomUUID(),
          status: 'waiting_confirmation',
          resumedFrom: r1.id,
        };
        state.runs.push(r1);
        if (t !== 1) state.runs.push(r2);
        state.messages.push({
          id: messageId,
          runId: r1.id,
          role: 'user',
          text: 'Original request',
          contexts: [],
          createdAt: time,
        });
        if (t !== 1)
          state.messages.push({
            id: randomUUID(),
            runId: r2.id,
            role: 'assistant',
            text: 'Persisted final delivery',
            contexts: [],
            createdAt: time,
          });
        state.tasks.push({
          id: taskId,
          runId: t === 2 ? r2.id : r1.id,
          requestMessageId: messageId,
          goal: 'Original goal',
          goalRevision: 1,
          delivery: 'answer',
          structured: false,
          criteria: [],
          progress: [],
          status: 'waiting_confirmation',
          check: {
            goalRevision: 1,
            hasFinalDelivery: true,
            boundaryKey: 'legacy',
            status: 'satisfied',
            checkedAt: time,
          },
          modelRequests: 4,
          toolCalls: 2,
          repairCount: 1,
          createdAt: time,
          updatedAt: time,
        });
        expected.set(taskId, t === 1 ? r1.id : r2.id);
      }
      // Seed the fixed historical schema explicitly; today's typed store includes later nullable columns.
      for (const [sequence, run] of state.runs.entries()) {
        await legacy.query(
          'INSERT INTO agent_runs(id,task_id,conversation_id,sequence,client_operation_id,session_id,status,model_id,network_enabled,trace_id,created_at,lease_owner,lease_expires_at,fencing_token,resumed_from,model_requests,tool_calls) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)',
          [
            run.id,
            run.taskId,
            id,
            sequence + 1,
            run.clientOperationId,
            run.sessionId,
            run.status,
            run.modelId,
            run.networkEnabled,
            run.traceId,
            run.createdAt,
            run.leaseOwner,
            run.leaseExpiresAt,
            run.fencingToken,
            run.resumedFrom ?? null,
            run.modelRequests ?? 0,
            run.toolCalls ?? 0,
          ],
        );
      }
      for (const [sequence, message] of state.messages.entries()) {
        await legacy.query(
          'INSERT INTO agent_messages(id,conversation_id,run_id,sequence,role,text,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [message.id, id, message.runId, sequence + 1, message.role, message.text, message.createdAt],
        );
      }
      for (const task of state.tasks) {
        await legacy.query(
          'INSERT INTO agent_tasks(id,conversation_id,run_id,request_message_id,goal,goal_revision,delivery,structured,criteria,progress,status,result,"check",model_requests,tool_calls,repair_count,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)',
          [
            task.id,
            id,
            task.runId,
            task.requestMessageId,
            task.goal,
            task.goalRevision,
            task.delivery,
            task.structured,
            JSON.stringify(task.criteria),
            JSON.stringify(task.progress),
            task.status,
            null,
            JSON.stringify(task.check),
            task.modelRequests,
            task.toolCalls,
            task.repairCount,
            task.createdAt,
            task.updatedAt,
          ],
        );
      }
    }
    const before = (await legacy.query('SELECT * FROM agent_tasks ORDER BY id')).rows;
    const immutable = async () =>
      (
        await legacy.query(
          `SELECT jsonb_build_object('runs', (SELECT jsonb_agg(to_jsonb(r) - 'interaction' ORDER BY id) FROM agent_runs r), 'messages', (SELECT jsonb_agg(m ORDER BY id) FROM agent_messages m)) AS snapshot`,
        )
      ).rows;
    const facts = await immutable();
    await migrate(connection.db, { migrationsFolder });
    await migrate(connection.db, { migrationsFolder });
    const after = (await legacy.query('SELECT * FROM agent_tasks ORDER BY id')).rows;
    expect(after).toEqual(before.map(row => ({ ...row, run_id: expected.get(row.id), question: null })));
    expect(await immutable()).toEqual(facts);
    for (const id of conversations) {
      const state = await store.read(actor, id);
      for (const task of state.tasks) {
        expect(task.runId).toBe(expected.get(task.id));
        const run = state.runs.find(run => run.id === task.runId)!;
        if (!run.resumedFrom) continue;
        projectAgentTaskProposalStatus(state, run.resumedFrom);
        expect(task.status).toBe('waiting_confirmation');
        projectAgentTaskProposalStatus(state, run.id);
        expect(task.status).toBe('completed');
      }
    }
  } finally {
    await legacy.end();
    await connection.close();
    if (created) await admin.query(`DROP DATABASE "${databaseName}"`);
    await admin.end();
    await rm(folder, { recursive: true, force: true });
  }
});
