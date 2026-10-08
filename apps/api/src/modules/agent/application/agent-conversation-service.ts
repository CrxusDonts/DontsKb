import type { ActorContext } from '@dontskb/shared';
import type { AgentEvent, Conversation, ConversationPurpose, ConversationGroup } from '../domain/agent-state';
import { publicRun, publicProposal } from './agent-public-state';
import { AgentStore } from './agent-store';

export type AgentConversationUpdate = { title?: string; archived?: boolean };

export class AgentConversationService {
  constructor(private readonly store: AgentStore) {}

  list(actor: ActorContext, query: string, archived: boolean, cursor?: string, group?: ConversationGroup) {
    return this.store.list(actor, query, archived, cursor, group);
  }

  create(
    actor: ActorContext,
    clientOperationId: string,
    title: string,
    purpose: ConversationPurpose = 'chat',
  ): Promise<Conversation> {
    return this.store.create(actor, clientOperationId, title, purpose);
  }

  async messagePage(actor: ActorContext, id: string, before?: string, limit = 30) {
    const page = await this.store.readMessagePage(actor, id, before, limit);
    return { ...page, runs: page.runs.map(publicRun), proposals: page.proposals.map(publicProposal) };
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
