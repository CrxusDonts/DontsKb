import type { ActorContext } from '@dontskb/shared';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { AgentConversationService } from '../../../../../src/modules/agent/application/agent-conversation-service';
import type { AgentStore } from '../../../../../src/modules/agent/application/agent-store';
import type { AgentState } from '../../../../../src/modules/agent/domain/agent-state';

const actor = { userId: randomUUID(), workspaceId: randomUUID() } as ActorContext;

function state(): AgentState {
  return {
    schemaVersion: 1,
    conversation: {
      id: randomUUID(),
      title: '旧标题',
      purpose: 'blog_metadata',
      archived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    messages: [],
    runs: [],
    proposals: [],
    tasks: [],
    artifacts: [],
    sequence: 0,
  };
}

describe('AgentConversationService', () => {
  it('updates conversation metadata through the control-state command and emits a snapshot event', async () => {
    const current = state();
    const emit = vi.fn();
    const mutateControl = vi.fn(async (_actor, _id, operation) => operation(current, emit));
    const service = new AgentConversationService({ mutateControl } as unknown as AgentStore);

    await expect(service.update(actor, current.conversation.id, { title: '新标题', archived: true })).resolves.toEqual(
      expect.objectContaining({ title: '新标题', archived: true, purpose: 'blog_metadata' }),
    );
    expect(mutateControl).toHaveBeenCalledOnce();
    expect(emit).toHaveBeenCalledWith('snapshot_changed', null);
  });
});

it('returns history page metadata without worker credentials or proposal write payloads', async () => {
  const current = state();
  const readMessagePage = vi.fn(async () => ({
    items: [],
    nextCursor: null,
    tasks: [],
    artifacts: [],
    runs: [
      {
        id: 'run',
        sessionId: 'private-session',
        leaseOwner: 'worker',
        leaseExpiresAt: 'lease',
        fencingToken: 7,
        modelBinding: { baseUrl: 'private-provider' },
        status: 'completed',
      },
    ],
    proposals: [
      {
        id: 'proposal',
        request: { private: true },
        decisionOperationId: 'private-operation',
        decisionHash: 'private-hash',
        status: 'applied',
        receipt: { revision: 2 },
      },
    ],
  }));
  const service = new AgentConversationService({ readMessagePage } as unknown as AgentStore);
  const result = await service.messagePage(actor, current.conversation.id);
  expect(result.runs).toEqual([{ id: 'run', status: 'completed' }]);
  expect(result.proposals).toEqual([
    { id: 'proposal', status: 'applied', receipt: { revision: 2 }, decisionOperationId: 'private-operation' },
  ]);
});

it('forwards explicit purposes and history groups without changing title semantics', async () => {
  const create = vi.fn().mockResolvedValue(state().conversation);
  const list = vi.fn().mockResolvedValue({ items: [], nextCursor: null });
  const service = new AgentConversationService({ create, list } as unknown as AgentStore);
  const id = randomUUID();
  await service.create(actor, id, '任意标题', 'blog_metadata');
  expect(create).toHaveBeenLastCalledWith(actor, id, '任意标题', 'blog_metadata');
  await service.create(actor, id, '默认');
  expect(create).toHaveBeenLastCalledWith(actor, id, '默认', 'chat');
  await service.list(actor, '关键字', true, id, 'tasks');
  expect(list).toHaveBeenLastCalledWith(actor, '关键字', true, id, 'tasks');
});
