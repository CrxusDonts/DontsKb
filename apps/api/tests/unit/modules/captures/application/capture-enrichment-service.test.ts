import { randomUUID } from 'node:crypto';
import type { ActorContext } from '@dontskb/shared';
import { describe, expect, it, vi } from 'vitest';
import { CaptureEnrichmentService } from '../../../../../src/modules/captures/application/capture-enrichment-service';
import type { CaptureEnrichmentJob } from '../../../../../src/modules/captures/application/capture-enrichment-ports';
import type { AgentService } from '../../../../../src/modules/agent/application/agent-service';
import type { AgentConversationService } from '../../../../../src/modules/agent/application/agent-conversation-service';
import type { SettingsService } from '../../../../../src/modules/settings/application/settings-service';
import type { AgentNetwork } from '../../../../../src/modules/agent/application/network-tools';
const actor = { userId: randomUUID(), workspaceId: randomUUID() } as ActorContext;
const result = { title: '提取标题', summary: '原文摘要', suggestions: ['与已有的主题笔记合并'], limitations: null };
function fixture(url: string | null = null) {
  const job: CaptureEnrichmentJob = {
    captureId: randomUUID(),
    workspaceId: actor.workspaceId,
    actorId: actor.userId,
    operationId: randomUUID(),
    sessionId: randomUUID(),
    rawText: url ?? '原始想法',
    sourceUrl: url,
    kind: url ? 'link' : 'note',
    trashed: false,
    status: 'pending',
    body: null,
    result: null,
    conversationId: null,
    runId: null,
    taskId: null,
    errorCode: null,
    leaseOwner: randomUUID(),
    leaseExpiresAt: new Date(Date.now() + 60000),
  };
  const writes: Record<string, unknown>[] = [];
  const store = {
    get: vi.fn(),
    stopTrashed: vi.fn(async () => true),
    retry: vi.fn(),
    claim: vi.fn(async () => [structuredClone(job)]),
    update: vi.fn(async (_job: CaptureEnrichmentJob, patch: Record<string, unknown>) => {
      writes.push(patch);
      Object.assign(job, patch);
      return true;
    }),
  };
  const network = {
    extract: vi.fn(async () => ({
      sources: [{ url, text: '网页正文', fetchedAt: new Date().toISOString(), truncated: false, status: 'extracted' }],
    })),
  };
  const config = { tavily: { enabled: true, apiKey: 'test-key' } };
  const settings = { getRuntime: vi.fn(async () => config) };
  const conversationId = randomUUID(),
    runId = randomUUID(),
    taskId = randomUUID();
  const conversations = { authorize: vi.fn(async () => true), create: vi.fn(async () => ({ id: conversationId })) };
  const state = {
    tasks: [{ id: taskId, status: 'completed' }],
    runs: [{ id: runId, taskId, status: 'completed', clientOperationId: job.operationId }],
    artifacts: [{ id: randomUUID(), taskId, kind: 'draft', revision: 1, createdAt: '2026-10-07' }],
  };
  const agent = {
    sendCaptureEnrichment: vi.fn(async (..._args: Parameters<AgentService['sendCaptureEnrichment']>) => ({
      id: runId,
      taskId,
    })),
    captureEnrichmentState: vi.fn(async () => (job.runId ? state : { tasks: [], runs: [], artifacts: [] })),
    taskArtifact: vi.fn(async () => ({ content: JSON.stringify(result) })),
    resume: vi.fn(async () => ({ id: runId, taskId })),
    cancel: vi.fn(async () => ({})),
  };
  const service = new CaptureEnrichmentService(
    store,
    network as unknown as AgentNetwork,
    settings as unknown as SettingsService,
    agent as unknown as AgentService,
    conversations as unknown as AgentConversationService,
  );
  const tick = () => service.runBatch(randomUUID(), new AbortController().signal);
  return { job, store, network, config, settings, conversations, agent, state, writes, service, tick };
}
describe('automatic capture enrichment', () => {
  it('starts text as a frozen paged context and publishes only the completed task draft', async () => {
    const f = fixture();
    await f.tick();
    expect(f.conversations.create).toHaveBeenCalledWith(
      actor,
      f.job.captureId,
      '收集卡片 · AI 处理',
      'capture_enrichment',
    );
    expect(f.network.extract).not.toHaveBeenCalled();
    expect(f.agent.sendCaptureEnrichment).toHaveBeenCalledWith(
      actor,
      f.job.sessionId,
      expect.any(String),
      expect.objectContaining({
        clientOperationId: f.job.operationId,
        contexts: [expect.objectContaining({ kind: 'draft', text: '原始想法' })],
      }),
    );
    await f.tick();
    expect(f.job).toMatchObject({ status: 'ready', result });
    expect(f.writes.every(patch => !('rawText' in patch) && !('organizationState' in patch))).toBe(true);
  });
  it('persists extracted body separately before sending and preserves its truncation flag', async () => {
    const f = fixture('https://example.com/article');
    f.network.extract.mockResolvedValue({
      sources: [
        {
          url: f.job.sourceUrl,
          text: '文'.repeat(40000),
          fetchedAt: new Date().toISOString(),
          truncated: true,
          status: 'extracted',
        },
      ],
    });
    await f.tick();
    expect(f.job.body).toMatchObject({
      text: '文'.repeat(40000),
      truncated: true,
      url: f.job.sourceUrl,
      provider: 'tavily',
    });
    expect(f.writes[0]).toMatchObject({ status: 'extracting' });
    expect(f.agent.sendCaptureEnrichment.mock.calls[0]?.[3]).toEqual(
      expect.objectContaining({ text: expect.stringContaining('已截断') }),
    );
    expect(f.job.rawText).toBe(f.job.sourceUrl);
  });
  it('does not access providers after the source session is revoked', async () => {
    const f = fixture('https://example.com');
    f.conversations.authorize.mockResolvedValue(false);
    await f.tick();
    expect(f.job).toMatchObject({ status: 'unavailable', errorCode: 'session_revoked' });
    expect(f.network.extract).not.toHaveBeenCalled();
    expect(f.agent.sendCaptureEnrichment).not.toHaveBeenCalled();
  });
  it('keeps the saved link when extraction is unavailable rather than treating snippets as its body', async () => {
    const f = fixture('https://example.com');
    f.config.tavily.enabled = false;
    await f.tick();
    expect(f.job).toMatchObject({ status: 'unavailable', body: null, errorCode: 'network_unconfigured' });
    expect(f.network.extract).not.toHaveBeenCalled();
  });
  it('preserves successfully extracted material after a model failure', async () => {
    const f = fixture('https://example.com');
    f.agent.sendCaptureEnrichment.mockRejectedValue(new Error('model unavailable'));
    await f.tick();
    expect(f.job).toMatchObject({ status: 'unavailable', errorCode: 'agent_failed', body: { text: '网页正文' } });
  });
  it.each(['failed', 'cancelled', 'interrupted'])('does not publish a draft from a %s run', async status => {
    const f = fixture();
    await f.tick();
    f.state.runs[0]!.status = status;
    await f.tick();
    expect(f.job.status).toBe('unavailable');
    expect(f.job.result).toBeNull();
  });
  it('does not invent a result when the Agent completes without its own valid JSON draft', async () => {
    const f = fixture();
    await f.tick();
    f.agent.taskArtifact.mockResolvedValue({ content: '不是 JSON' });
    await f.tick();
    expect(f.job).toMatchObject({ status: 'unavailable', errorCode: 'invalid_result', result: null });
  });
  it('fences a superseded job before external work starts', async () => {
    const f = fixture('https://example.com');
    f.store.update.mockResolvedValue(false);
    await f.tick();
    expect(f.network.extract).not.toHaveBeenCalled();
    expect(f.agent.sendCaptureEnrichment).not.toHaveBeenCalled();
  });
});

describe('enrichment crash recovery', () => {
  it('stops the bound Agent before releasing a trashed job without publishing results', async () => {
    const f = fixture();
    await f.tick();
    f.job.trashed = true;
    f.state.runs[0]!.status = 'running';
    await f.tick();
    expect(f.agent.cancel).toHaveBeenCalledWith(actor, f.job.runId);
    expect(f.agent.captureEnrichmentState).toHaveBeenLastCalledWith(
      actor,
      f.job.conversationId,
      f.job.operationId,
      f.job.runId,
      false,
    );
    expect(f.store.stopTrashed).toHaveBeenCalledWith(expect.objectContaining({ trashed: true }), expect.any(Date));
    expect(f.agent.cancel.mock.invocationCallOrder[0]).toBeLessThan(f.store.stopTrashed.mock.invocationCallOrder[0]!);
    expect(f.job.result).toBeNull();
  });
  it('cancels a bound run when its source session is revoked', async () => {
    const f = fixture();
    await f.tick();
    f.state.runs[0]!.status = 'running';
    f.conversations.authorize.mockResolvedValue(false);
    await f.tick();
    expect(f.agent.cancel).toHaveBeenCalledWith(actor, f.job.runId);
    expect(f.job).toMatchObject({ status: 'unavailable', errorCode: 'session_revoked' });
  });
  it('reuses an acknowledged Agent operation after a lost binding instead of starting it again', async () => {
    const f = fixture();
    await f.tick();
    f.job.runId = null;
    f.job.taskId = null;
    f.agent.captureEnrichmentState.mockResolvedValue(f.state);
    await f.tick();
    expect(f.agent.sendCaptureEnrichment).toHaveBeenCalledTimes(1);
    expect(f.job.runId).toBe(f.state.runs[0]!.id);
    expect(f.writes.every(patch => patch.status !== 'pending')).toBe(true);
  });
  it('replays a missing receipt without dropping the processing reservation', async () => {
    const f = fixture();
    await f.tick();
    f.agent.captureEnrichmentState.mockResolvedValue({ tasks: [], runs: [], artifacts: [] });
    await f.tick();
    expect(f.agent.sendCaptureEnrichment).toHaveBeenCalledTimes(2);
    expect(f.agent.sendCaptureEnrichment.mock.calls[1]?.[3].clientOperationId).toBe(f.job.operationId);
    expect(f.job.status).toBe('summarizing');
    expect(f.writes.every(patch => patch.status !== 'pending')).toBe(true);
  });
  it('resumes the same interrupted task only when a new retry operation was queued', async () => {
    const f = fixture();
    await f.tick();
    f.state.runs[0]!.status = 'interrupted';
    await f.tick();
    expect(f.agent.resume).not.toHaveBeenCalled();
    f.job.operationId = randomUUID();
    f.job.status = 'pending';
    await f.tick();
    expect(f.agent.resume).toHaveBeenCalledWith(actor, f.job.sessionId, f.state.runs[0]!.id, f.job.operationId);
  });
});

it('skips image-only captures explicitly without calling the model', async () => {
  const f = fixture();
  f.job.kind = 'image';
  f.job.rawText = '';
  await f.tick();
  expect(f.job).toMatchObject({ status: 'skipped', errorCode: 'image_unsupported' });
  expect(f.agent.sendCaptureEnrichment).not.toHaveBeenCalled();
});
it('does not publish artifacts before the run completes or from another task', async () => {
  const f = fixture();
  await f.tick();
  f.state.runs[0]!.status = 'running';
  await f.tick();
  expect(f.job.status).toBe('summarizing');
  expect(f.agent.taskArtifact).not.toHaveBeenCalled();
  f.state.runs[0]!.status = 'completed';
  f.state.artifacts[0]!.taskId = randomUUID();
  await f.tick();
  expect(f.job).toMatchObject({ status: 'unavailable', errorCode: 'missing_result' });
});
it('rejects search snippets as extracted body and makes a link extraction failure visible', async () => {
  const f = fixture('https://example.com');
  f.network.extract.mockResolvedValue({ sources: [] });
  await f.tick();
  expect(f.job).toMatchObject({ status: 'unavailable', errorCode: 'extraction_failed', body: null });
  expect(f.agent.sendCaptureEnrichment).not.toHaveBeenCalled();
});

it('does not confuse a completed model run with an accepted task result', async () => {
  const f = fixture();
  await f.tick();
  f.state.tasks[0]!.status = 'blocked';
  await f.tick();
  expect(f.job).toMatchObject({ status: 'unavailable', errorCode: 'incomplete_result', result: null });
});
