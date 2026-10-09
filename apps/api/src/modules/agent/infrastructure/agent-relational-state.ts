import { isDeepStrictEqual } from 'node:util';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import {
  agentConversations,
  agentMessageContexts,
  agentMessages,
  agentProposals,
  agentRunSteps,
  agentRuns,
  agentTaskArtifacts,
  agentTasks,
} from '../../../db/schema';
import type { AgentControlScope } from '../application/agent-store';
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
    toolScope: run.toolScope ?? null,
    ...(run.interaction ? { interaction: run.interaction } : {}),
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
/** SQL selection is shared by projection and lease locking, including old unresolved proposals. */
export function controlRunFilter(db: DatabaseClient | Transaction, id: string, scope: AgentControlScope) {
  const proposalRuns = db
    .select({ runId: agentProposals.runId })
    .from(agentProposals)
    .where(
      and(
        eq(agentProposals.conversationId, id),
        or(
          scope.includeActive !== false ? inArray(agentProposals.status, ['pending', 'executing']) : undefined,
          scope.proposalId ? eq(agentProposals.id, scope.proposalId) : undefined,
        ),
      ),
    );
  return and(
    eq(agentRuns.conversationId, id),
    or(
      scope.includeActive !== false
        ? inArray(agentRuns.status, ['running', 'waiting_confirmation', 'queued'])
        : undefined,
      scope.runId ? eq(agentRuns.id, scope.runId) : undefined,
      scope.runIds?.length ? inArray(agentRuns.id, scope.runIds) : undefined,
      scope.taskId ? eq(agentRuns.taskId, scope.taskId) : undefined,
      scope.clientOperationId ? eq(agentRuns.clientOperationId, scope.clientOperationId) : undefined,
      scope.includeActive !== false || scope.proposalId ? inArray(agentRuns.id, proposalRuns) : undefined,
      sql`false`,
    ),
  );
}
export async function projectState(
  db: DatabaseClient | Transaction,
  row: typeof agentConversations.$inferSelect,
  includeMessages = true,
  scope?: AgentControlScope,
  includeTimeline = scope === undefined,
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
  const runs = await db
    .select()
    .from(agentRuns)
    .where(scope ? controlRunFilter(db, id, scope) : eq(agentRuns.conversationId, id))
    .orderBy(agentRuns.sequence);
  const runIds = runs.map(run => run.id);
  const steps =
    includeTimeline && (!scope || runIds.length)
      ? await db
          .select()
          .from(agentRunSteps)
          .where(and(eq(agentRunSteps.conversationId, id), scope ? inArray(agentRunSteps.runId, runIds) : undefined))
          .orderBy(agentRunSteps.sequence)
      : [];
  const proposals =
    scope?.includeProposals === false
      ? []
      : await db
          .select()
          .from(agentProposals)
          .where(
            and(
              eq(agentProposals.conversationId, id),
              scope ? or(runIds.length ? inArray(agentProposals.runId, runIds) : undefined, sql`false`) : undefined,
            ),
          )
          .orderBy(agentProposals.sequence);
  const selectedTaskIds = [...new Set(runs.map(run => run.taskId))];
  const tasks =
    !scope || selectedTaskIds.length
      ? await db
          .select()
          .from(agentTasks)
          .where(and(eq(agentTasks.conversationId, id), scope ? inArray(agentTasks.id, selectedTaskIds) : undefined))
          .orderBy(agentTasks.createdAt)
      : [];
  // Legacy checks predate hasFinalDelivery. Recover that single fact from the
  // authoritative assistant row, scoped to the checked goal's latest run.
  const legacy = tasks.filter(
    task => task.check?.goalRevision === task.goalRevision && task.check.hasFinalDelivery === undefined,
  );
  if (legacy.length) {
    const finalRuns = includeMessages
      ? messages.filter(message => message.role === 'assistant' && message.text.trim()).map(message => message.runId)
      : (
          await db
            .select({ runId: agentMessages.runId })
            .from(agentMessages)
            .where(
              and(
                eq(agentMessages.conversationId, id),
                inArray(
                  agentMessages.runId,
                  legacy.map(task => task.runId),
                ),
                eq(agentMessages.role, 'assistant'),
                sql`length(trim(${agentMessages.text})) > 0`,
              ),
            )
        ).map(message => message.runId);
    for (const task of legacy) task.check = { ...task.check!, hasFinalDelivery: finalRuns.includes(task.runId) };
  }
  // A resumed task may still require receipts from an earlier run. Load those
  // explicit proposal IDs without dragging in the rest of the conversation.
  if (scope && !includeTimeline && scope.includeProposals !== false) {
    const requiredIds = tasks
      .flatMap(task => task.result?.proposalIds ?? [])
      .filter(proposalId => !proposals.some(proposal => proposal.id === proposalId));
    if (requiredIds.length) {
      const required = await db
        .select()
        .from(agentProposals)
        .where(and(eq(agentProposals.conversationId, id), inArray(agentProposals.id, requiredIds)));
      proposals.push(...required);
      const missingRuns = [...new Set(required.map(proposal => proposal.runId))].filter(
        runId => !runs.some(run => run.id === runId),
      );
      if (missingRuns.length)
        runs.push(
          ...(await db
            .select()
            .from(agentRuns)
            .where(and(eq(agentRuns.conversationId, id), inArray(agentRuns.id, missingRuns)))),
        );
      runs.sort((left, right) => left.sequence - right.sequence);
      proposals.sort((left, right) => left.sequence - right.sequence);
    }
  }
  const taskIds = tasks.map(task => task.id);
  const artifacts =
    taskIds.length && (!scope || scope.includeArtifacts)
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
      purpose: row.purpose ?? 'chat',
      archived: row.archived,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    },
    sequence: row.sequence,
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
      ...(r.toolScope ? { toolScope: r.toolScope } : {}),
      ...(r.interaction ? { interaction: r.interaction } : {}),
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
      ...(task.question ? { question: task.question } : {}),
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
  for (const run of after.runs) {
    const previous = before.runs.find(r => r.id === run.id);
    if (!previous) await tx.insert(agentRuns).values({ ...runValues(run), sequence: ++counters.runSequence });
    else {
      if (previous.interaction && !same(previous.interaction, run.interaction))
        throw new Error('Agent interaction capabilities are immutable');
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
  let proposalSequence: number | undefined;
  for (const proposal of after.proposals) {
    const previous = before.proposals.find(p => p.id === proposal.id);
    if (!previous) {
      if (proposalSequence === undefined) {
        const [latest] = await tx
          .select({ sequence: agentProposals.sequence })
          .from(agentProposals)
          .where(eq(agentProposals.conversationId, conversationId))
          .orderBy(desc(agentProposals.sequence))
          .limit(1);
        proposalSequence = latest?.sequence ?? -1;
      }
      await tx.insert(agentProposals).values({
        ...proposal,
        conversationId,
        sequence: ++proposalSequence,
        expiresAt: new Date(proposal.expiresAt),
        action: proposal.action ?? null,
        receipt: proposal.receipt ?? null,
        decisionOperationId: proposal.decisionOperationId ?? null,
        decisionHash: proposal.decisionHash ?? null,
      });
    } else {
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
      ...(task.question ? { question: task.question } : previous?.question ? { question: null } : {}),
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
        runId: previous.runId,
        goal: previous.goal,
        goalRevision: previous.goalRevision,
        delivery: previous.delivery,
        structured: previous.structured,
        criteria: previous.criteria,
        progress: previous.progress,
        status: previous.status,
        result: previous.result ?? null,
        check: previous.check ?? null,
        question: previous.question ?? null,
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
