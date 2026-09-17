import type { ActorContext } from '@dontskb/shared';
import { randomUUID } from 'node:crypto';
import { AgentConflictError, InvalidAgentRequestError } from '../../src/modules/agent/application/agent-errors';
import { AgentStore } from '../../src/modules/agent/application/agent-store';
import type { AgentRun, AgentState } from '../../src/modules/agent/domain/agent-state';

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

/** Test-only state-backed port implementation. Production stores must implement
 * targeted persistence commands instead of inheriting aggregate fallbacks. */
export abstract class AgentMemoryStore extends AgentStore {
  async readProposalReceipts(actor: ActorContext, id: string) {
    return (await this.read(actor, id)).proposals.slice(-50);
  }
  async readTaskArtifact(actor: ActorContext, id: string, taskId: string, artifactId: string, revision: number) {
    const artifact = (await this.read(actor, id)).artifacts.find(
      item => item.taskId === taskId && item.id === artifactId && item.revision === revision,
    );
    return artifact?.content === undefined ? undefined : { ...artifact, content: artifact.content };
  }

  async appendTaskArtifact(
    actor: ActorContext,
    id: string,
    run: AgentRun,
    artifact: Parameters<AgentStore['appendTaskArtifact']>[3],
  ) {
    return this.mutate(actor, id, state => {
      assertLease(state, run);
      const items = state.artifacts.filter(item => item.taskId === run.taskId);
      if (items.length >= 100 || items.reduce((sum, item) => sum + item.size, 0) + artifact.content.length > 1_048_576)
        throw new InvalidAgentRequestError('Task artifact limit exceeded');
      const revision = Math.max(0, ...items.filter(item => item.id === artifact.id).map(item => item.revision)) + 1;
      const value = { ...artifact, revision, size: artifact.content.length, createdAt: new Date().toISOString() };
      state.artifacts.push(value);
      return value;
    });
  }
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
          .map(step => step.usage as import('../../src/modules/agent/domain/agent-state').AgentUsage);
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

  readControl(actor: ActorContext, id: string): Promise<AgentState> {
    return this.read(actor, id);
  }

  mutateControl<T>(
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
    return {
      items,
      nextCursor: start > 0 ? items[0]!.id : null,
      runs: state.runs,
      proposals: state.proposals,
      tasks: state.tasks,
      artifacts: state.artifacts,
    };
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
}
