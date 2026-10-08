import type { ActorContext } from '@dontskb/shared';
import type {
  AgentEvent,
  AgentProposal,
  AgentRun,
  AgentState,
  AgentTaskArtifact,
  AgentTaskArtifactContent,
  Conversation,
  ConversationPurpose,
  ConversationGroup,
} from '../domain/agent-state';
/** Control projections contain only live work and explicitly addressed history. They never contain timelines. */
export type AgentControlScope = {
  runId?: string;
  runIds?: string[];
  taskId?: string;
  proposalId?: string;
  clientOperationId?: string;
  includeActive?: boolean;
  includeProposals?: boolean;
  includeArtifacts?: boolean;
};
export type AgentHistory = Pick<AgentState, 'runs' | 'proposals' | 'tasks' | 'artifacts'>;
export abstract class AgentStore {
  abstract readProposalReceipts(
    actor: ActorContext,
    id: string,
  ): Promise<Pick<AgentProposal, 'id' | 'documentId' | 'summary' | 'status' | 'receipt'>[]>;
  abstract readTaskArtifact(
    actor: ActorContext,
    id: string,
    taskId: string,
    artifactId: string,
    revision: number,
  ): Promise<AgentTaskArtifactContent | undefined>;
  abstract appendTaskArtifact(
    actor: ActorContext,
    id: string,
    run: AgentRun,
    artifact: Omit<AgentTaskArtifact, 'revision' | 'size' | 'createdAt'> & { content: string },
  ): Promise<AgentTaskArtifactContent>;
  abstract renewLease(actor: ActorContext, id: string, run: AgentRun): Promise<void>;
  abstract emitRunEvent(
    actor: ActorContext,
    id: string,
    run: AgentRun,
    type: string,
    payload: Record<string, unknown>,
  ): Promise<void>;
  abstract readControl(actor: ActorContext, id: string, scope?: AgentControlScope): Promise<AgentState>;
  abstract mutateControl<T>(
    actor: ActorContext,
    id: string,
    operation: (
      state: AgentState,
      emit: (type: string, runId: string | null, payload?: Record<string, unknown>) => void,
    ) => T | Promise<T>,
    scope?: AgentControlScope,
  ): Promise<T>;
  abstract readMessagePage(
    actor: ActorContext,
    id: string,
    before?: string,
    limit?: number,
  ): Promise<
    AgentHistory & {
      items: AgentState['messages'];
      nextCursor: string | null;
      live?: Record<string, string>;
      responsePhases?: Record<string, 'generating' | 'checking' | 'repairing'>;
      sequence?: number;
    }
  >;
  abstract readSnapshot(
    actor: ActorContext,
    id: string,
  ): Promise<
    AgentState & {
      nextMessageCursor: string | null;
      live: Record<string, string>;
      responsePhases?: Record<string, 'generating' | 'checking' | 'repairing'>;
    }
  >;
  abstract create(actor: ActorContext, id: string, title: string, purpose?: ConversationPurpose): Promise<Conversation>;
  abstract list(
    actor: ActorContext,
    query: string,
    archived: boolean,
    cursor?: string,
    group?: ConversationGroup,
  ): Promise<{ items: Conversation[]; nextCursor: string | null }>;
  abstract read(actor: ActorContext, id: string, scope?: AgentControlScope): Promise<AgentState>;
  abstract mutate<T>(
    actor: ActorContext,
    id: string,
    operation: (
      state: AgentState,
      emit: (type: string, runId: string | null, payload?: Record<string, unknown>) => void,
    ) => T | Promise<T>,
    scope?: AgentControlScope,
  ): Promise<T>;
  abstract events(actor: ActorContext, id: string, after: number): Promise<AgentEvent[]>;
  abstract remove(actor: ActorContext, id: string): Promise<void>;
  abstract authorize(actor: ActorContext, sessionId: string): Promise<boolean>;
  abstract findRun(actor: ActorContext, runId: string): Promise<string>;
  abstract findProposal(actor: ActorContext, proposalId: string): Promise<string>;
}
