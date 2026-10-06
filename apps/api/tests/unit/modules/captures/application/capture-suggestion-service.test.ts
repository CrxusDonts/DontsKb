import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ActorContext } from '@dontskb/shared';
import type { AgentService } from '../../../../../src/modules/agent/application/agent-service';
import type { AgentConversationService } from '../../../../../src/modules/agent/application/agent-conversation-service';
import { CaptureSuggestionService } from '../../../../../src/modules/captures/application/capture-suggestion-service';
import type { CaptureWorkflowPort } from '../../../../../src/modules/captures/application/capture-workflow-port';
const actor = {} as ActorContext;
function fixture() {
  const id = randomUUID();
  const taskId = randomUUID();
  const runId = randomUUID();
  const conversationId = randomUUID();
  const preview = {
    clientOperationId: id,
    items: [{ id: randomUUID(), baseRevision: 2 }],
    title: '整理页',
    parentId: null,
    markdown: '完整原始材料',
    digest: 'a'.repeat(64),
  };
  let suggestion: { conversationId: string; runId: string; taskId: string } | undefined;
  const workflow = {
    readPreview: vi.fn(async () => ({ preview, ...(suggestion ? { suggestion } : {}) })),
    bindSuggestion: vi.fn(async (_actor, _id, value) => {
      suggestion = value;
    }),
    mergePreview: vi.fn(async (a, value, synthesis) => ({ ...value, markdown: synthesis, digest: 'b'.repeat(64) })),
  };
  const state = {
    runs: [{ id: runId, taskId, status: 'completed' }],
    artifacts: [
      { id: randomUUID(), taskId: 'another-task', kind: 'draft', createdAt: '2099-01-01', revision: 9 },
      { id: randomUUID(), taskId, kind: 'draft', createdAt: '2026-01-01', revision: 1 },
    ],
  };
  const agent = {
    send: vi.fn(async () => ({ id: runId, taskId })),
    snapshot: vi.fn(async () => state),
    taskArtifact: vi.fn(async () => ({ content: '本任务整理建议' })),
    cancel: vi.fn(async () => {}),
  };
  const conversations = { create: vi.fn(async () => ({ id: conversationId })) };
  const service = new CaptureSuggestionService(
    workflow as unknown as CaptureWorkflowPort,
    agent as unknown as AgentService,
    conversations as unknown as AgentConversationService,
  );
  return { id, taskId, runId, conversationId, preview, workflow, state, agent, conversations, service };
}
describe('capture AI suggestions reuse durable Agent tasks', () => {
  it('freezes materials, starts one Agent task, selects only its draft, and requires adoption before preview', async () => {
    const f = fixture();
    const suggestion = await f.service.start(actor, 'auth-session', f.id);
    expect(f.agent.send).toHaveBeenCalledWith(
      actor,
      'auth-session',
      f.conversationId,
      expect.objectContaining({ clientOperationId: f.id, contexts: [], text: expect.stringContaining('完整原始材料') }),
    );
    expect(f.agent.taskArtifact).toHaveBeenCalledWith(actor, f.conversationId, f.taskId, f.state.artifacts[1]!.id, 1);
    expect(suggestion.markdown).toBe('本任务整理建议');
    expect(f.workflow.mergePreview).not.toHaveBeenCalled();
    await f.service.start(actor, 'auth-session', f.id);
    expect(f.agent.send).toHaveBeenCalledTimes(1);
    const adopted = await f.service.adopt(actor, f.id);
    const replay = await f.service.adopt(actor, f.id);
    expect(adopted.clientOperationId).toBe(replay.clientOperationId);
    expect(f.workflow.mergePreview).toHaveBeenCalledWith(
      actor,
      expect.objectContaining({ items: f.preview.items, title: f.preview.title, parentId: null }),
      '本任务整理建议',
    );
  });
  it('does not adopt a still-running or failed task, even when a draft exists', async () => {
    const f = fixture();
    await f.service.start(actor, 'session', f.id);
    f.state.runs[0]!.status = 'running';
    await expect(f.service.adopt(actor, f.id)).rejects.toThrow();
    f.state.runs[0]!.status = 'failed';
    await expect(f.service.adopt(actor, f.id)).rejects.toThrow();
    expect(f.workflow.mergePreview).not.toHaveBeenCalled();
    await f.service.cancel(actor, f.id);
    expect(f.agent.cancel).toHaveBeenCalledWith(actor, f.runId);
  });
});
