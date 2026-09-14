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
    checkpoints: {},
  };
}

describe('AgentConversationService', () => {
  it('updates conversation metadata through the control-state command and emits a snapshot event', async () => {
    const current = state();
    const emit = vi.fn();
    const mutateControl = vi.fn(async (_actor, _id, operation) => operation(current, emit));
    const service = new AgentConversationService({ mutateControl } as unknown as AgentStore);

    await expect(service.update(actor, current.conversation.id, { title: '新标题', archived: true })).resolves.toEqual(
      expect.objectContaining({ title: '新标题', archived: true }),
    );
    expect(mutateControl).toHaveBeenCalledOnce();
    expect(emit).toHaveBeenCalledWith('snapshot_changed', null);
  });
});
