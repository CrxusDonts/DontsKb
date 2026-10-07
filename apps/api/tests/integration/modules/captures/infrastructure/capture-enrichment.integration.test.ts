import { CaptureEnrichmentService } from '../../../../../src/modules/captures/application/capture-enrichment-service';
import { AgentConversationService } from '../../../../../src/modules/agent/application/agent-conversation-service';
import { AgentService } from '../../../../../src/modules/agent/application/agent-service';
import { AgentProposalService } from '../../../../../src/modules/agent/application/agent-proposal-service';
import { noopAgentObserver } from '../../../../../src/modules/agent/application/agent-observer';
import { DrizzleAgentStore } from '../../../../../src/modules/agent/infrastructure/drizzle-agent-store';
import type { AgentEngine } from '../../../../../src/modules/agent/application/agent-engine';
import type { SettingsService } from '../../../../../src/modules/settings/application/settings-service';
import type { DocumentService } from '../../../../../src/modules/knowledge/application/document-service';
import type { DocumentChangesService } from '../../../../../src/modules/knowledge/application/document-changes-service';
import type { SearchService } from '../../../../../src/modules/search/application/search-service';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { ActorContext } from '@dontskb/shared';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import { captureEnrichments, captures, authSessions, agentRuns } from '../../../../../src/db/schema';
import { CaptureService } from '../../../../../src/modules/captures/application/capture-service';
import { DrizzleCaptureRepository } from '../../../../../src/modules/captures/infrastructure/drizzle-capture-repository';
import { DrizzleCaptureEnrichmentStore } from '../../../../../src/modules/captures/infrastructure/drizzle-capture-enrichment-store';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

describe('capture enrichment durable queue', () => {
  const databaseName = `capture_ai_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(requireIntegrationDatabaseUrl());
  const admin = new Client({ connectionString: url.href });
  url.pathname = `/${databaseName}`;
  const client = createDatabaseClient(url.href),
    repo = new DrizzleCaptureRepository(client.db);
  const store = new DrizzleCaptureEnrichmentStore(client.db),
    capturesService = new CaptureService(repo);
  let actor: ActorContext, stranger: ActorContext;
  let created = false;
  const sessionId = randomUUID();
  const now = () => new Date(Date.now() + 1000);
  beforeAll(async () => {
    await admin.connect();
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    created = true;
    await migrate(client.db, {
      migrationsFolder: fileURLToPath(new URL('../../../../../src/db/migrations/', import.meta.url)),
    });
    actor = await seedWorkspaceOwner(client.db, { member: true });
    stranger = await seedWorkspaceOwner(client.db, { member: true });
    await client.db.insert(authSessions).values({
      id: sessionId,
      userId: actor.userId,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 3600000),
    });
  });
  afterEach(async () => {
    await client.db.delete(captures).where(eq(captures.workspaceId, actor.workspaceId));
  });
  afterAll(async () => {
    try {
      await client.close();
      if (created) await admin.query(`DROP DATABASE "${databaseName}"`);
    } finally {
      await admin.end();
    }
  });
  async function create(rawText = '原始想法') {
    return (
      await capturesService.createWithOutcome(
        actor,
        { clientOperationId: randomUUID(), rawText, source: 'web', userTitle: '我的标题' },
        sessionId,
      )
    ).receipt.captureId;
  }
  it('enqueues atomically once and exposes lightweight summaries without extracted bodies', async () => {
    const input = { clientOperationId: randomUUID(), rawText: 'https://example.com/article', source: 'web' as const };
    const first = await capturesService.createWithOutcome(actor, input, sessionId);
    const replay = await capturesService.createWithOutcome(actor, input, randomUUID());
    expect(replay).toEqual({ receipt: first.receipt, created: false });
    const rows = await client.db.select().from(captureEnrichments);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ sessionId, operationId: input.clientOperationId, status: 'pending' });
    const page = await capturesService.list(actor);
    expect(page.items[0]!.enrichment).toEqual({ status: 'pending', title: null, summary: null, errorCode: null });
    expect(page.items[0]!.enrichment).not.toHaveProperty('body');
  });
  it('reclaims expired leases and fences stale, expired and superseded attempts', async () => {
    const id = await create();
    const start = now();
    const [one] = await store.claim(randomUUID(), start, 3);
    expect(await store.claim(randomUUID(), new Date(start.getTime() + 1000), 3)).toHaveLength(0);
    expect(await store.update(one!, { status: 'ready' }, new Date(start.getTime() + 60001), null)).toBe(false);
    const [two] = await store.claim(randomUUID(), new Date(start.getTime() + 60001), 3);
    expect(await store.update(one!, { status: 'ready' }, new Date(start.getTime() + 60002), null)).toBe(false);
    expect(
      await store.update(
        two!,
        { status: 'unavailable', errorCode: 'interrupted' },
        new Date(start.getTime() + 60002),
        null,
      ),
    ).toBe(true);
    const operation = randomUUID();
    await store.retry(actor, id, sessionId, operation, new Date(start.getTime() + 60003));
    await store.retry(actor, id, sessionId, operation, new Date(start.getTime() + 60004));
    expect(await store.update(two!, { status: 'ready' }, new Date(start.getTime() + 60004), null)).toBe(false);
    expect((await store.get(actor, id))!.status).toBe('pending');
  });
  it('stores body and results independently while preserving user edits, state and revision', async () => {
    const id = await create('https://example.com');
    const start = now();
    const [job] = await store.claim(randomUUID(), start, 3);
    await capturesService.update(actor, id, { baseRevision: 1, note: '用户备注' });
    const before = await capturesService.get(actor, id);
    const body = {
      text: '网页正文',
      url: 'https://example.com',
      fetchedAt: start.toISOString(),
      provider: 'tavily' as const,
      truncated: false,
    };
    expect(await store.update(job!, { body }, start)).toBe(true);
    const result = { title: 'AI 标题', summary: '摘要', suggestions: ['关联主题'], limitations: null };
    expect(await store.update(job!, { status: 'ready', result }, start, null)).toBe(true);
    const after = await capturesService.get(actor, id);
    expect(after).toMatchObject({
      rawText: before.rawText,
      userTitle: '我的标题',
      note: '用户备注',
      organizationState: 'pending',
      revision: before.revision,
      updatedAt: before.updatedAt,
      displayTitle: '我的标题',
    });
    expect((await store.get(actor, id))!).toMatchObject({ body, result });
    const page = await capturesService.list(actor);
    expect(page.items[0]!.enrichment).not.toHaveProperty('body');
    await capturesService.update(actor, id, { baseRevision: after.revision, userTitle: null });
    expect((await capturesService.get(actor, id)).displayTitle).toBe('AI 标题');
  });
  it('denies cross-owner reads/retries and cannot finish a trashed capture', async () => {
    const id = await create();
    const start = now();
    const [job] = await store.claim(randomUUID(), start, 3);
    await expect(store.get(stranger, id)).rejects.toThrow();
    await expect(store.retry(stranger, id, sessionId, randomUUID(), start)).rejects.toThrow();
    await capturesService.trash(actor, id, 1);
    expect(await store.update(job!, { status: 'ready' }, start, null)).toBe(false);
  });
  it('rejects a new retry while work is active or ready', async () => {
    const id = await create();
    await expect(store.retry(actor, id, sessionId, randomUUID(), now())).rejects.toThrow();
  });
  it.each(['ready', 'trashed'] as const)(
    'runs the real Agent store through %s completion with its restricted scope',
    async mode => {
      const id = await create();
      const agentStore = new DrizzleAgentStore(client.db);
      const settings = {
        getRuntime: async () => ({
          defaultModelId: 'fixture-model',
          connections: [
            {
              id: 'fixture-provider',
              enabled: true,
              apiKey: 'fixture-only',
              baseUrl: 'https://example.test',
              models: [
                {
                  id: 'fixture-model',
                  name: 'Fixture',
                  enabled: true,
                  supportsImages: false,
                  supportsReasoning: false,
                  contextWindow: 32000,
                  maxOutputTokens: 1000,
                },
              ],
            },
          ],
        }),
      } as unknown as SettingsService;
      const expected = { title: '任务标题', summary: '材料摘要', suggestions: ['关联到研究主题'], limitations: null };
      const engine: AgentEngine = {
        execute: async input => {
          if (mode === 'trashed') {
            if (input.signal.aborted) return;
            await new Promise<void>(resolve => input.signal.addEventListener('abort', () => resolve(), { once: true }));
            return;
          }
          expect(input.tools.map(tool => tool.name)).not.toContain('prepare_change');
          await input.tools
            .find(tool => tool.name === 'save_task_artifact')!
            .execute(
              { kind: 'draft', title: '收集处理结果', content: JSON.stringify(expected) },
              { invocationId: 'fixture-artifact' },
            );
          await input.emit('assistant_message', { text: '已交付摘要' });
          await input.checkResult?.([{ role: 'assistant', content: [{ type: 'text', text: '已交付摘要' }] }]);
        },
      };
      const changes = {} as DocumentChangesService;
      const agent = new AgentService(
        agentStore,
        engine,
        settings,
        {} as DocumentService,
        changes,
        {} as SearchService,
        new AgentProposalService(agentStore, changes, async () => noopAgentObserver),
        async () => noopAgentObserver,
      );
      const conversations = new AgentConversationService(agentStore);
      const worker = new CaptureEnrichmentService(
        store,
        { search: vi.fn(), extract: vi.fn() },
        settings,
        agent,
        conversations,
      );
      try {
        await worker.runBatch(randomUUID(), new AbortController().signal);
        await vi.waitFor(async () => {
          const [run] = await client.db
            .select()
            .from(agentRuns)
            .where(
              eq(
                agentRuns.clientOperationId,
                (await client.db.select().from(captureEnrichments).where(eq(captureEnrichments.captureId, id)))[0]!
                  .operationId,
              ),
            );
          expect(run?.status).toBe(mode === 'trashed' ? 'running' : 'completed');
          expect(run?.toolScope).toBe('capture_enrichment');
        });
        const [binding] = await client.db.select().from(captureEnrichments).where(eq(captureEnrichments.captureId, id));
        if (mode === 'trashed') await capturesService.trash(actor, id, 1);
        else {
          await agentStore.mutate(actor, binding!.conversationId!, state => {
            const later = { ...state.runs[0]!, id: randomUUID(), clientOperationId: randomUUID() };
            state.runs.push(later);
            for (let index = 0; index < 35; index++)
              state.messages.push({
                id: randomUUID(),
                runId: later.id,
                role: 'assistant',
                text: `后续消息 ${index}`,
                contexts: [],
                createdAt: new Date().toISOString(),
              });
          });
          expect(
            (await agent.snapshot(actor, binding!.conversationId!)).runs.some(
              run => run.clientOperationId === binding!.operationId,
            ),
          ).toBe(false);
        }
        await client.db
          .update(captureEnrichments)
          .set({ availableAt: new Date() })
          .where(eq(captureEnrichments.captureId, id));
        await worker.runBatch(randomUUID(), new AbortController().signal);
        expect(await store.get(actor, id)).toMatchObject(
          mode === 'trashed'
            ? { status: 'unavailable', errorCode: 'capture_trashed', result: null }
            : { status: 'ready', result: expected },
        );
        if (mode === 'trashed')
          expect(
            (await agent.captureEnrichmentState(actor, binding!.conversationId!, binding!.operationId)).runs[0]?.status,
          ).toBe('cancelled');
        expect((await capturesService.get(actor, id)).organizationState).toBe('pending');
      } finally {
        await agent.onModuleDestroy();
      }
    },
  );
  it('bounds active background processing across worker owners rather than only limiting each claim', async () => {
    for (let index = 0; index < 6; index++) await create();
    const start = now();
    const concurrent = await Promise.all(Array.from({ length: 3 }, () => store.claim(randomUUID(), start, 3)));
    expect(concurrent.flat()).toHaveLength(3);
    const first = concurrent.find(jobs => jobs.length > 0)!;
    expect(first).toHaveLength(3);
    expect(await store.claim(randomUUID(), start, 3)).toHaveLength(0);
    for (const job of first)
      await store.update(job, { status: 'summarizing' }, start, new Date(start.getTime() + 10000));
    expect(await store.claim(randomUUID(), new Date(start.getTime() + 1000), 3)).toHaveLength(0);
    const polls = await store.claim(randomUUID(), new Date(start.getTime() + 10001), 3);
    expect(polls.map(job => job.captureId).sort()).toEqual(first.map(job => job.captureId).sort());
    await store.update(polls[0]!, { status: 'ready' }, new Date(start.getTime() + 10001), null);
    const next = await store.claim(randomUUID(), new Date(start.getTime() + 10002), 3);
    expect(next).toHaveLength(1);
  });
  it('retains a processing slot across trash and restore until the worker stops its task', async () => {
    for (let index = 0; index < 4; index++) await create();
    const start = now(),
      first = await store.claim(randomUUID(), start, 3);
    for (const job of first)
      await store.update(job, { status: 'summarizing' }, start, new Date(start.getTime() + 10000));
    const trashed = await capturesService.trash(actor, first[0]!.captureId, 1);
    expect(await store.claim(randomUUID(), new Date(start.getTime() + 1000), 3)).toHaveLength(0);
    const restored = await capturesService.restore(actor, first[0]!.captureId, trashed.revision);
    expect(await store.claim(randomUUID(), new Date(start.getTime() + 1001), 3)).toHaveLength(0);
    const trashedAgain = await capturesService.trash(actor, first[0]!.captureId, restored.revision);
    const polls = await store.claim(randomUUID(), new Date(start.getTime() + 10001), 3);
    const stopped = polls.find(job => job.captureId === first[0]!.captureId)!;
    expect(stopped.trashed).toBe(true);
    expect(await store.update(stopped, { status: 'ready' }, new Date(start.getTime() + 10001), null)).toBe(false);
    expect(await store.stopTrashed(stopped, new Date(start.getTime() + 10001))).toBe(true);
    expect(await store.get(actor, stopped.captureId)).toMatchObject({
      status: 'unavailable',
      errorCode: 'capture_trashed',
      result: null,
    });
    await capturesService.restore(actor, stopped.captureId, trashedAgain.revision);
    expect(await store.claim(randomUUID(), new Date(start.getTime() + 10002), 3)).toHaveLength(1);
    await store.retry(actor, stopped.captureId, sessionId, randomUUID(), new Date(start.getTime() + 10003));
    expect(await store.claim(randomUUID(), new Date(start.getTime() + 10004), 3)).toHaveLength(0);
  });
});
