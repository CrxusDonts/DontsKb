import type { ActorContext } from '@dontskb/shared';
import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { DocumentChangesService } from '../../../../../src/modules/knowledge/application/document-changes-service';
import { AgentProposalService } from '../../../../../src/modules/agent/application/agent-proposal-service';
import type { AgentStore } from '../../../../../src/modules/agent/application/agent-store';
import type { AgentState } from '../../../../../src/modules/agent/domain/agent-state';

const actor = { userId: randomUUID(), workspaceId: randomUUID() } as ActorContext;

describe('AgentProposalService', () => {
  it('persists a rejected decision binding before continuing the conversation', async () => {
    const proposalId = randomUUID();
    const operationId = randomUUID();
    const digest = createHash('sha256').update('proposal').digest('hex');
    const conversationId = randomUUID();
    const runId = randomUUID();
    const state: AgentState = {
      schemaVersion: 1,
      conversation: {
        id: conversationId,
        title: '对话',
        archived: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      messages: [],
      runs: [
        {
          id: runId,
          taskId: runId,
          conversationId,
          clientOperationId: randomUUID(),
          sessionId: 'session',
          status: 'waiting_confirmation',
          modelId: 'model',
          networkEnabled: false,
          traceId: 'a'.repeat(32),
          createdAt: new Date().toISOString(),
          leaseOwner: '',
          leaseExpiresAt: new Date().toISOString(),
          fencingToken: 1,
        },
      ],
      proposals: [
        {
          id: proposalId,
          runId,
          documentId: randomUUID(),
          baseRevision: 1,
          summary: '摘要',
          digest,
          request: {},
          preview: {},
          status: 'pending',
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        },
      ],
      tasks: [
        {
          id: runId,
          runId,
          requestMessageId: randomUUID(),
          goal: '修改',
          goalRevision: 1,
          delivery: 'proposal',
          structured: true,
          criteria: ['完成'],
          progress: [],
          status: 'waiting_confirmation',
          check: {
            goalRevision: 1,
            boundaryKey: 'checked',
            status: 'satisfied',
            hasFinalDelivery: true,
            checkedAt: new Date().toISOString(),
          },
          result: {
            goalRevision: 1,
            summary: '完成',
            satisfiedCriteria: ['完成'],
            unmetCriteria: [],
            proposalIds: [proposalId],
          },
          modelRequests: 1,
          toolCalls: 1,
          repairCount: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      artifacts: [],
      sequence: 0,
    };
    const store = {
      authorize: vi.fn(async () => true),
      findProposal: vi.fn(async () => conversationId),
      mutateControl: vi.fn(async (_actor, _id, operation) => operation(state, vi.fn())),
    } as unknown as AgentStore;
    const continueConversation = vi.fn(async () => undefined);
    const service = new AgentProposalService(store, {} as DocumentChangesService);

    await expect(
      service.decide(actor, 'session', proposalId, digest, false, operationId, continueConversation),
    ).resolves.toEqual(expect.objectContaining({ id: proposalId, status: 'rejected' }));
    expect(state.proposals[0]).toMatchObject({
      decisionOperationId: operationId,
      status: 'rejected',
    });
    expect(state.proposals[0]?.decisionHash).toMatch(/^[a-f0-9]{64}$/);
    expect(state.tasks[0]?.status).toBe('completed');
    expect(continueConversation).toHaveBeenCalledWith(conversationId);
  });
});
