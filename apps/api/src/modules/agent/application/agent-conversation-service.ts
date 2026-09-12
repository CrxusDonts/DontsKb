import type { ActorContext } from '@dontskb/shared';
import type { AgentEvent, Conversation } from '../domain/agent-state';
import { AgentStore } from './agent-store';

export type AgentConversationUpdate = { title?: string; archived?: boolean };

export class AgentConversationService {
  constructor(private readonly store: AgentStore) {}

  list(actor: ActorContext, query: string, archived: boolean, cursor?: string) {
    return this.store.list(actor, query, archived, cursor);
  }

  create(actor: ActorContext, clientOperationId: string, title: string): Promise<Conversation> {
    return this.store.create(actor, clientOperationId, title);
  }

  messagePage(actor: ActorContext, id: string, before?: string, limit = 30) {
    return this.store.readMessagePage(actor, id, before, limit);
  }

  update(actor: ActorContext, id: string, input: AgentConversationUpdate): Promise<Conversation> {
    return this.store.mutateControl(actor, id, (state, emit) => {
      Object.assign(state.conversation, input);
      emit('snapshot_changed', null);
      return state.conversation;
    });
  }

  remove(actor: ActorContext, id: string): Promise<void> {
    return this.store.remove(actor, id);
  }

  async assertExists(actor: ActorContext, id: string): Promise<void> {
    await this.store.readControl(actor, id);
  }

  authorize(actor: ActorContext, sessionId: string): Promise<boolean> {
    return this.store.authorize(actor, sessionId);
  }

  events(actor: ActorContext, id: string, after: number): Promise<AgentEvent[]> {
    return this.store.events(actor, id, after);
  }
}
