import { isDeepStrictEqual } from 'node:util';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import {
  agentConversations,
  agentMessages,
  agentMessageContexts,
  agentRuns,
  agentRunSteps,
  agentProposals,
  agentTasks,
  agentTaskArtifacts,
} from '../../../db/schema';
import type { AgentRun, AgentState } from '../domain/agent-state';
export type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];
export const same = isDeepStrictEqual;
export function changed<T extends object>(before: T, after: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(after).filter(([key, value]) => !same(before[key as keyof T], value)),
  ) as Partial<T>;
}
export function runValues(run: AgentRun) {
  return {
    id: run.id,
    taskId: run.taskId,
    conversationId: run.conversationId,
    clientOperationId: run.clientOperationId,
    sessionId: run.sessionId,
    status: run.status,
    modelId: run.modelId,
    modelBinding: run.modelBinding ?? null,
    networkEnabled: run.networkEnabled,
    traceId: run.traceId,
    createdAt: new Date(run.createdAt),
    errorCode: run.errorCode ?? null,
    leaseOwner: run.leaseOwner,
    leaseExpiresAt: new Date(run.leaseExpiresAt),
    fencingToken: run.fencingToken,
    resumedFrom: run.resumedFrom ?? null,
    usage: run.usage ?? null,
    modelRequests: run.modelRequests ?? 0,
    toolCalls: run.toolCalls ?? 0,
  };
}
export async function projectState(
  db: DatabaseClient | Transaction,
  row: typeof agentConversations.$inferSelect,
  includeMessages = true,
): Promise<AgentState> {
  const id = row.id;
  const messages = includeMessages
    ? await db.select().from(agentMessages).where(eq(agentMessages.conversationId, id)).orderBy(agentMessages.sequence)
    : [];
  const contexts = includeMessages
    ? await db
        .select()
        .from(agentMessageContexts)
        .where(eq(agentMessageContexts.conversationId, id))
        .orderBy(agentMessageContexts.sequence)
    : [];
  const runs = await db.select().from(agentRuns).where(eq(agentRuns.conversationId, id)).orderBy(agentRuns.sequence);
  const steps = await db
    .select()
    .from(agentRunSteps)
    .where(eq(agentRunSteps.conversationId, id))
    .orderBy(agentRunSteps.sequence);
  const proposals = await db
    .select()
    .from(agentProposals)
    .where(eq(agentProposals.conversationId, id))
    .orderBy(agentProposals.sequence);
  const tasks = await db
    .select()
    .from(agentTasks)
    .where(eq(agentTasks.conversationId, id))
    .orderBy(agentTasks.createdAt);
  const taskIds = tasks.map(task => task.id);
  const artifacts = taskIds.length
    ? await db
        .select({
          id: agentTaskArtifacts.id,
          taskId: agentTaskArtifacts.taskId,
          revision: agentTaskArtifacts.revision,
          kind: agentTaskArtifacts.kind,
          title: agentTaskArtifacts.title,
          source: agentTaskArtifacts.source,
          createdAt: agentTaskArtifacts.createdAt,
          size: sql<number>`length(${agentTaskArtifacts.content})`,
        })
        .from(agentTaskArtifacts)
        .where(inArray(agentTaskArtifacts.taskId, taskIds))
        .orderBy(agentTaskArtifacts.createdAt)
    : [];
  return {
    schemaVersion: 1,
    conversation: {
      id,
      title: row.title,
      archived: row.archived,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    },
    sequence: row.sequence,
    checkpoints: {},
    messages: messages.map(m => ({
      id: m.id,
      runId: m.runId,
      role: m.role,
      text: m.text,
      createdAt: m.createdAt.toISOString(),
      contexts: contexts.filter(c => c.messageId === m.id).map(c => c.payload),
    })),
    runs: runs.map(r => ({
      id: r.id,
      taskId: r.taskId,
      conversationId: id,
      clientOperationId: r.clientOperationId,
      sessionId: r.sessionId,
      status: r.status,
      modelId: r.modelId,
      ...(r.modelBinding ? { modelBinding: r.modelBinding } : {}),
      networkEnabled: r.networkEnabled,
      traceId: r.traceId,
      createdAt: r.createdAt.toISOString(),
      ...(r.errorCode !== null ? { errorCode: r.errorCode } : {}),
      leaseOwner: r.leaseOwner,
      leaseExpiresAt: r.leaseExpiresAt.toISOString(),
      fencingToken: r.fencingToken,
      ...(r.resumedFrom ? { resumedFrom: r.resumedFrom } : {}),
      ...(r.usage ? { usage: r.usage } : {}),
      modelRequests: r.modelRequests,
      toolCalls: r.toolCalls,
      ...(steps.some(s => s.runId === r.id)
        ? { timeline: steps.filter(s => s.runId === r.id).map(s => s.payload) }
        : {}),
    })),
    proposals: proposals.map(p => ({
      id: p.id,
      runId: p.runId,
      documentId: p.documentId,
      baseRevision: p.baseRevision,
      digest: p.digest,
      summary: p.summary,
      request: p.request,
      preview: p.preview,
      status: p.status,
      expiresAt: p.expiresAt.toISOString(),
      ...(p.action ? { action: p.action } : {}),
      ...(p.receipt !== null ? { receipt: p.receipt } : {}),
      ...(p.decisionOperationId !== null ? { decisionOperationId: p.decisionOperationId } : {}),
      ...(p.decisionHash !== null ? { decisionHash: p.decisionHash } : {}),
    })),
    tasks: tasks.map(task => ({
      id: task.id,
      runId: task.runId,
      requestMessageId: task.requestMessageId,
      goal: task.goal,
      goalRevision: task.goalRevision,
      delivery: task.delivery,
      structured: task.structured,
      criteria: task.criteria,
      progress: task.progress,
      status: task.status,
      ...(task.result ? { result: task.result } : {}),
      ...(task.check ? { check: task.check } : {}),
      modelRequests: task.modelRequests,
      toolCalls: task.toolCalls,
      repairCount: task.repairCount,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    })),
    artifacts: artifacts.map(artifact => ({
      id: artifact.id,
      taskId: artifact.taskId,
      revision: artifact.revision,
      kind: artifact.kind,
      title: artifact.title,
      size: Number(artifact.size),
      ...(artifact.source ? { source: artifact.source } : {}),
      createdAt: artifact.createdAt.toISOString(),
    })),
  };
}
/** Low-frequency control transitions only write changed rows/columns. */
export async function persistState(
  tx: Transaction,
  before: AgentState,
  after: AgentState,
  counters: { messageSequence: number; runSequence: number },
) {
  const conversationId = after.conversation.id;
  for (const key of ['runs', 'messages', 'proposals', 'tasks', 'artifacts'] as const) {
    if (before[key].some(row => !after[key].some(current => current.id === row.id)))
      throw new Error('Agent history rows cannot be removed by a control mutation');
  }
  if (Object.keys(after.checkpoints).length) throw new Error('Use saveCheckpoint to persist checkpoints');
  for (const run of after.runs) {
    const previous = before.runs.find(r => r.id === run.id);
    if (!previous) await tx.insert(agentRuns).values({ ...runValues(run), sequence: ++counters.runSequence });
    else {
      const delta = changed(runValues(previous), runValues(run));
      if (Object.keys(delta).length)
        await tx
          .update(agentRuns)
          .set(delta)
          .where(and(eq(agentRuns.conversationId, conversationId), eq(agentRuns.id, run.id)));
    }
    for (const [sequence, step] of (run.timeline ?? []).entries()) {
      if (same(previous?.timeline?.[sequence], step)) continue;
      await tx
        .insert(agentRunSteps)
        .values({ conversationId, runId: run.id, sequence, spanId: String(step.spanId ?? sequence), payload: step })
        .onConflictDoUpdate({ target: [agentRunSteps.runId, agentRunSteps.spanId], set: { payload: step } });
    }
  }
  for (const message of after.messages) {
    const previous = before.messages.find(m => m.id === message.id);
    if (previous) {
      if (!same(previous, message)) throw new Error('Agent messages and contexts are immutable');
      continue;
    }
    await tx.insert(agentMessages).values({
      id: message.id,
      conversationId,
      runId: message.runId,
      sequence: ++counters.messageSequence,
      role: message.role,
      text: message.text,
      createdAt: new Date(message.createdAt),
    });
    if (message.contexts.length)
      await tx
        .insert(agentMessageContexts)
        .values(
          message.contexts.map((payload, sequence) => ({ conversationId, messageId: message.id, sequence, payload })),
        );
  }
  for (const [sequence, proposal] of after.proposals.entries()) {
    const previous = before.proposals.find(p => p.id === proposal.id);
    if (!previous)
      await tx.insert(agentProposals).values({
        ...proposal,
        conversationId,
        sequence,
        expiresAt: new Date(proposal.expiresAt),
        action: proposal.action ?? null,
        receipt: proposal.receipt ?? null,
        decisionOperationId: proposal.decisionOperationId ?? null,
        decisionHash: proposal.decisionHash ?? null,
      });
    else {
      const {
        status: _oldStatus,
        receipt: _oldReceipt,
        decisionOperationId: _oldDecisionOperationId,
        decisionHash: _oldDecisionHash,
        ...oldImmutable
      } = previous;
      const {
        status: _status,
        receipt: _receipt,
        decisionOperationId: _decisionOperationId,
        decisionHash: _decisionHash,
        ...immutable
      } = proposal;
      if (!same(oldImmutable, immutable)) throw new Error('Agent proposal payloads are immutable');
      const delta = changed(
        {
          status: previous.status,
          receipt: previous.receipt ?? null,
          decisionOperationId: previous.decisionOperationId ?? null,
          decisionHash: previous.decisionHash ?? null,
        },
        {
          status: proposal.status,
          receipt: proposal.receipt ?? null,
          decisionOperationId: proposal.decisionOperationId ?? null,
          decisionHash: proposal.decisionHash ?? null,
        },
      );
      if (Object.keys(delta).length)
        await tx
          .update(agentProposals)
          .set(delta)
          .where(and(eq(agentProposals.conversationId, conversationId), eq(agentProposals.id, proposal.id)));
    }
  }
  for (const task of after.tasks) {
    const previous = before.tasks.find(item => item.id === task.id);
    const values = {
      id: task.id,
      conversationId,
      runId: task.runId,
      requestMessageId: task.requestMessageId,
      goal: task.goal,
      goalRevision: task.goalRevision,
      delivery: task.delivery,
      structured: task.structured,
      criteria: task.criteria,
      progress: task.progress,
      status: task.status,
      result: task.result ?? null,
      check: task.check ?? null,
      modelRequests: task.modelRequests,
      toolCalls: task.toolCalls,
      repairCount: task.repairCount,
      createdAt: new Date(task.createdAt),
      updatedAt: new Date(task.updatedAt),
    };
    if (!previous) await tx.insert(agentTasks).values(values);
    else {
      const previousValues = {
        ...values,
        goal: previous.goal,
        goalRevision: previous.goalRevision,
        delivery: previous.delivery,
        structured: previous.structured,
        criteria: previous.criteria,
        progress: previous.progress,
        status: previous.status,
        result: previous.result ?? null,
        check: previous.check ?? null,
        modelRequests: previous.modelRequests,
        toolCalls: previous.toolCalls,
        repairCount: previous.repairCount,
        updatedAt: new Date(previous.updatedAt),
      };
      const delta = changed(previousValues, values);
      if (Object.keys(delta).length) await tx.update(agentTasks).set(delta).where(eq(agentTasks.id, task.id));
    }
  }
  if (!same(before.artifacts, after.artifacts)) throw new Error('Use appendTaskArtifact to persist task artifacts');
}
