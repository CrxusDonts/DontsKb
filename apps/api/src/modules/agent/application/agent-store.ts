import { randomUUID } from 'node:crypto';
import type { ActorContext } from '@dontskb/shared';
import type { AgentEvent, AgentRun, AgentState, Conversation } from '../domain/agent-state';
import { AgentConflictError, InvalidAgentRequestError } from './agent-errors';
function assertLease(state: AgentState, run: AgentRun) {
  const current = state.runs.find(candidate => candidate.id === run.id);
  if (
    !current ||
    current.status !== 'running' ||
    current.leaseOwner !== run.leaseOwner ||
    current.fencingToken !== run.fencingToken ||
    Date.parse(current.leaseExpiresAt) < Date.now()
  )
    throw new AgentConflictError('Run lease is no longer valid');
  return current;
}
function ancestorCheckpoint(state: AgentState, beforeRunId: string) {
  const index = state.runs.findIndex(run => run.id === beforeRunId);
  return index < 0
    ? undefined
    : state.runs
        .slice(0, index)
        .reverse()
        .find(run => state.checkpoints[run.id] !== undefined);
}
export abstract class AgentStore {
  // Compatibility defaults for in-memory stores. Persistent adapters override
  // these commands with targeted writes and checkpoint-chain queries.
  async renewLease(actor: ActorContext, id: string, run: AgentRun): Promise<void> {
    await this.mutate(actor, id, state => {
      assertLease(state, run).leaseExpiresAt = new Date(Date.now() + 30000).toISOString();
    });
  }
  async emitRunEvent(
    actor: ActorContext,
    id: string,
    run: AgentRun,
    type: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await this.mutate(actor, id, (state, emit) => {
      const current = assertLease(state, run);
      if (type === 'model_status' || type === 'tool_status') {
        const steps = (current.timeline ??= []);
        const existingStep = steps.find(step => step.spanId === payload.spanId);
        if (existingStep) Object.assign(existingStep, payload, { updatedAt: new Date().toISOString() });
        else steps.push({ type, ...payload, createdAt: new Date().toISOString() });
        const usages = steps
          .filter(step => step.type === 'model_status' && step.usage)
          .map(step => step.usage as import('../domain/agent-state').AgentUsage);
        if (usages.length)
          current.usage = usages.reduce(
            (sum, usage) => ({
              inputTokens: sum.inputTokens + usage.inputTokens,
              outputTokens: sum.outputTokens + usage.outputTokens,
              totalTokens: sum.totalTokens + usage.totalTokens,
              cacheReadTokens: (sum.cacheReadTokens ?? 0) + (usage.cacheReadTokens ?? 0),
              cacheWriteTokens: (sum.cacheWriteTokens ?? 0) + (usage.cacheWriteTokens ?? 0),
            }),
            { inputTokens: 0, outputTokens: 0, totalTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
          );
      }
      if (type === 'assistant_message')
        state.messages.push({
          id: randomUUID(),
          runId: run.id,
          role: 'assistant',
          text: String(payload.text),
          contexts: [],
          createdAt: new Date().toISOString(),
        });
      emit(type, run.id, payload);
    });
  }
  async saveCheckpoint(actor: ActorContext, id: string, run: AgentRun, messages: unknown[]): Promise<void> {
    if (JSON.stringify(messages).length > 1_000_000) throw new Error('checkpoint_too_large');
    await this.mutate(actor, id, state => {
      assertLease(state, run);
      const ancestor = ancestorCheckpoint(state, run.id);
      state.checkpoints = {
        ...(ancestor ? { [ancestor.id]: state.checkpoints[ancestor.id]! } : {}),
        [run.id]: messages,
      };
    });
  }
  async loadCheckpoint(actor: ActorContext, id: string, beforeRunId: string): Promise<unknown[]> {
    const state = await this.read(actor, id);
    const ancestor = ancestorCheckpoint(state, beforeRunId);
    return ancestor ? state.checkpoints[ancestor.id]! : [];
  }
  async readControl(actor: ActorContext, id: string): Promise<AgentState> {
    return this.read(actor, id);
  }
  async mutateControl<T>(
    actor: ActorContext,
    id: string,
    operation: (
      state: AgentState,
      emit: (type: string, runId: string | null, payload?: Record<string, unknown>) => void,
    ) => T | Promise<T>,
  ): Promise<T> {
    return this.mutate(actor, id, operation);
  }
  async readMessagePage(actor: ActorContext, id: string, before?: string, limit = 30) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new InvalidAgentRequestError('Invalid message page limit');
    const state = await this.read(actor, id);
    const end = before ? state.messages.findIndex(message => message.id === before) : state.messages.length;
    if (end < 0) throw new InvalidAgentRequestError('Invalid message cursor');
    const start = Math.max(0, end - limit);
    const items = state.messages.slice(start, end);
    return { items, nextCursor: start > 0 ? items[0]!.id : null };
  }
  async readSnapshot(actor: ActorContext, id: string) {
    const state = await this.read(actor, id);
    const start = Math.max(0, state.messages.length - 30);
    return {
      ...state,
      messages: state.messages.slice(start),
      nextMessageCursor: start > 0 ? state.messages[start]!.id : null,
    };
  }
  abstract create(actor: ActorContext, id: string, title: string): Promise<Conversation>;
  abstract list(
    actor: ActorContext,
    query: string,
    archived: boolean,
    cursor?: string,
  ): Promise<{ items: Conversation[]; nextCursor: string | null }>;
  abstract read(actor: ActorContext, id: string): Promise<AgentState>;
  abstract mutate<T>(
    actor: ActorContext,
    id: string,
    operation: (
      state: AgentState,
      emit: (type: string, runId: string | null, payload?: Record<string, unknown>) => void,
    ) => T | Promise<T>,
  ): Promise<T>;
  abstract events(actor: ActorContext, id: string, after: number): Promise<AgentEvent[]>;
  abstract remove(actor: ActorContext, id: string): Promise<void>;
  abstract authorize(actor: ActorContext, sessionId: string): Promise<boolean>;
  abstract findRun(actor: ActorContext, runId: string): Promise<string>;
  abstract findProposal(actor: ActorContext, proposalId: string): Promise<string>;
}
