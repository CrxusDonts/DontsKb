import { createHash, randomUUID } from 'node:crypto';
import type { ActorContext } from '@dontskb/shared';
import { and, desc, eq, gt, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import {
  agentConversations as conversations,
  agentEvents,
  agentMessages,
  agentMessageContexts,
  agentRuns,
  agentRunSteps,
  agentProposals,
  agentCheckpointEntries,
  agentCheckpoints,
  agentTasks,
  agentTaskArtifacts,
  authSessions,
  workspaceMembers,
} from '../../../db/schema';
import { AgentStore, type AgentControlScope } from '../application/agent-store';
import { AgentConflictError, AgentNotFoundError, InvalidAgentRequestError } from '../application/agent-errors';
import type { AgentEvent, AgentRun, AgentState } from '../domain/agent-state';
import {
  changed,
  controlRunFilter,
  persistState,
  projectState,
  same,
  type Transaction,
} from './agent-relational-state';
import { syncAgentAssetReferences } from './sync-agent-asset-references';
function checkpointHash(message: unknown): string {
  const canonical = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(canonical)
      : value !== null && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value)
              .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
              .map(([key, child]) => [key, canonical(child)]),
          )
        : value;
  return createHash('sha256')
    .update(JSON.stringify(canonical(JSON.parse(JSON.stringify(message)))))
    .digest('hex');
}
function referenceInputs(state: AgentState) {
  return {
    contexts: state.messages
      .flatMap(message => message.contexts)
      .filter(context => context.assetId || context.content !== undefined)
      .map(context => ({ assetId: context.assetId, content: context.content })),
    previews: state.proposals
      .filter(proposal => ['pending', 'executing'].includes(proposal.status))
      .map(proposal => proposal.preview),
  };
}
export class DrizzleAgentStore extends AgentStore {
  constructor(private readonly db: DatabaseClient) {
    super();
  }
  private scope(actor: ActorContext) {
    return and(eq(conversations.workspaceId, actor.workspaceId), eq(conversations.userId, actor.userId));
  }
  private async lock(tx: Transaction, actor: ActorContext, id: string) {
    const [row] = await tx
      .select()
      .from(conversations)
      .where(and(this.scope(actor), eq(conversations.id, id)))
      .for('update');
    if (!row) throw new AgentNotFoundError();
    return row;
  }
  private async lease(tx: Transaction, id: string, run: AgentRun) {
    const [row] = await tx
      .select()
      .from(agentRuns)
      .where(
        and(
          eq(agentRuns.conversationId, id),
          eq(agentRuns.id, run.id),
          eq(agentRuns.status, 'running'),
          eq(agentRuns.leaseOwner, run.leaseOwner),
          eq(agentRuns.fencingToken, run.fencingToken),
          gt(agentRuns.leaseExpiresAt, new Date()),
        ),
      )
      .for('update');
    if (!row) throw new AgentConflictError('Run lease is no longer valid');
    return row;
  }
  async readTaskArtifact(actor: ActorContext, id: string, taskId: string, artifactId: string, revision: number) {
    return this.db.transaction(
      async tx => {
        const [conversation] = await tx
          .select({ id: conversations.id })
          .from(conversations)
          .where(and(this.scope(actor), eq(conversations.id, id)));
        if (!conversation) throw new AgentNotFoundError();
        const [artifact] = await tx
          .select()
          .from(agentTaskArtifacts)
          .innerJoin(agentTasks, eq(agentTasks.id, agentTaskArtifacts.taskId))
          .where(
            and(
              eq(agentTasks.conversationId, id),
              eq(agentTaskArtifacts.taskId, taskId),
              eq(agentTaskArtifacts.id, artifactId),
              eq(agentTaskArtifacts.revision, revision),
            ),
          );
        if (!artifact) return undefined;
        const value = artifact.agent_task_artifacts;
        return {
          id: value.id,
          taskId: value.taskId,
          revision: value.revision,
          kind: value.kind,
          title: value.title,
          content: value.content,
          size: value.content.length,
          ...(value.source ? { source: value.source } : {}),
          createdAt: value.createdAt.toISOString(),
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  async appendTaskArtifact(
    actor: ActorContext,
    id: string,
    run: AgentRun,
    artifact: Parameters<AgentStore['appendTaskArtifact']>[3],
  ) {
    return this.db.transaction(async tx => {
      await this.lock(tx, actor, id);
      await this.lease(tx, id, run);
      const [task] = await tx
        .select({ id: agentTasks.id })
        .from(agentTasks)
        .where(and(eq(agentTasks.conversationId, id), eq(agentTasks.id, run.taskId)))
        .for('update');
      if (!task || artifact.taskId !== task.id) throw new AgentConflictError('Task is unavailable');
      const [totals] = await tx
        .select({
          count: sql<number>`count(*)`,
          size: sql<number>`coalesce(sum(length(${agentTaskArtifacts.content})), 0)`,
        })
        .from(agentTaskArtifacts)
        .where(eq(agentTaskArtifacts.taskId, task.id));
      if (Number(totals?.count ?? 0) >= 100 || Number(totals?.size ?? 0) + artifact.content.length > 1_048_576)
        throw new InvalidAgentRequestError('Task artifact limit exceeded');
      const [latest] = await tx
        .select({ revision: sql<number>`coalesce(max(${agentTaskArtifacts.revision}), 0)` })
        .from(agentTaskArtifacts)
        .where(and(eq(agentTaskArtifacts.taskId, task.id), eq(agentTaskArtifacts.id, artifact.id)));
      const revision = Number(latest?.revision ?? 0) + 1;
      const createdAt = new Date();
      await tx.insert(agentTaskArtifacts).values({
        id: artifact.id,
        taskId: task.id,
        revision,
        kind: artifact.kind,
        title: artifact.title,
        content: artifact.content,
        source: artifact.source ?? null,
        createdAt,
      });
      return { ...artifact, revision, size: artifact.content.length, createdAt: createdAt.toISOString() };
    });
  }
  async create(actor: ActorContext, id: string, title: string) {
    const now = new Date();
    await this.db
      .insert(conversations)
      .values({ id, workspaceId: actor.workspaceId, userId: actor.userId, title, createdAt: now, updatedAt: now })
      .onConflictDoNothing();
    return (await this.read(actor, id)).conversation;
  }
  async list(actor: ActorContext, query: string, archived: boolean, cursor?: string) {
    const rows = await this.db
      .select({
        id: conversations.id,
        title: conversations.title,
        archived: conversations.archived,
        createdAt: conversations.createdAt,
        updatedAt: conversations.updatedAt,
      })
      .from(conversations)
      .where(
        and(
          this.scope(actor),
          eq(conversations.archived, archived),
          query
            ? sql`(${conversations.title} ilike ${`%${query}%`} or exists (select 1 from agent_messages m where m.conversation_id = ${conversations.id} and m.text ilike ${`%${query}%`}))`
            : undefined,
          cursor
            ? sql`(${conversations.updatedAt}, ${conversations.id}) < (select updated_at,id from agent_conversations where id = ${cursor}::uuid and workspace_id = ${actor.workspaceId}::uuid and user_id = ${actor.userId}::uuid)`
            : undefined,
        ),
      )
      .orderBy(desc(conversations.updatedAt), desc(conversations.id))
      .limit(31);
    return {
      items: rows.slice(0, 30).map(row => ({
        id: row.id,
        title: row.title,
        archived: row.archived,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      nextCursor: rows.length > 30 ? rows[29]!.id : null,
    };
  }
  private async messagePage(tx: Transaction, id: string, before: string | undefined, limit: number) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new InvalidAgentRequestError('Invalid message page limit');
    let sequence: number | undefined;
    if (before !== undefined) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(before))
        throw new InvalidAgentRequestError('Invalid message cursor');
      const [cursor] = await tx
        .select({ sequence: agentMessages.sequence })
        .from(agentMessages)
        .where(and(eq(agentMessages.conversationId, id), eq(agentMessages.id, before)));
      if (!cursor) throw new InvalidAgentRequestError('Invalid message cursor');
      sequence = cursor.sequence;
    }
    const rows = await tx
      .select()
      .from(agentMessages)
      .where(
        and(
          eq(agentMessages.conversationId, id),
          sequence === undefined ? undefined : lt(agentMessages.sequence, sequence),
        ),
      )
      .orderBy(desc(agentMessages.sequence))
      .limit(limit + 1);
    const selected = rows.slice(0, limit).reverse();
    const contexts = selected.length
      ? await tx
          .select()
          .from(agentMessageContexts)
          .where(
            and(
              eq(agentMessageContexts.conversationId, id),
              inArray(
                agentMessageContexts.messageId,
                selected.map(row => row.id),
              ),
            ),
          )
          .orderBy(agentMessageContexts.sequence)
      : [];
    return {
      items: selected.map(row => ({
        id: row.id,
        runId: row.runId,
        role: row.role,
        text: row.text,
        createdAt: row.createdAt.toISOString(),
        contexts: contexts.filter(context => context.messageId === row.id).map(context => context.payload),
      })),
      nextCursor: rows.length > limit ? selected[0]!.id : null,
    };
  }
  async readMessagePage(actor: ActorContext, id: string, before?: string, limit = 30) {
    return this.db.transaction(
      async tx => {
        const [row] = await tx
          .select()
          .from(conversations)
          .where(and(this.scope(actor), eq(conversations.id, id)));
        if (!row) throw new AgentNotFoundError();
        const page = await this.messagePage(tx, id, before, limit);
        const history = await projectState(
          tx,
          row,
          false,
          {
            runIds: [...new Set(page.items.map(message => message.runId))],
            includeActive: false,
            includeArtifacts: true,
          },
          true,
        );
        return {
          ...page,
          runs: history.runs,
          proposals: history.proposals,
          tasks: history.tasks,
          artifacts: history.artifacts,
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  async readSnapshot(actor: ActorContext, id: string) {
    return this.db.transaction(
      async tx => {
        const [row] = await tx
          .select()
          .from(conversations)
          .where(and(this.scope(actor), eq(conversations.id, id)));
        if (!row) throw new AgentNotFoundError();
        const page = await this.messagePage(tx, id, undefined, 30);
        const state = await projectState(
          tx,
          row,
          false,
          {
            runIds: [...new Set(page.items.map(message => message.runId))],
            includeArtifacts: true,
          },
          true,
        );
        return { ...state, messages: page.items, nextMessageCursor: page.nextCursor };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  async readProposalReceipts(actor: ActorContext, id: string) {
    return this.db.transaction(
      async tx => {
        const [conversation] = await tx
          .select({ id: conversations.id })
          .from(conversations)
          .where(and(this.scope(actor), eq(conversations.id, id)));
        if (!conversation) throw new AgentNotFoundError();
        const rows = await tx
          .select({
            id: agentProposals.id,
            documentId: agentProposals.documentId,
            summary: agentProposals.summary,
            status: agentProposals.status,
            receipt: agentProposals.receipt,
          })
          .from(agentProposals)
          .where(eq(agentProposals.conversationId, id))
          .orderBy(desc(agentProposals.sequence))
          .limit(50);
        return rows.reverse().map(({ receipt, ...row }) => ({ ...row, ...(receipt === null ? {} : { receipt }) }));
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  async readControl(actor: ActorContext, id: string, scope: AgentControlScope = {}) {
    return this.project(actor, id, false, scope);
  }
  async read(actor: ActorContext, id: string, scope?: AgentControlScope) {
    return this.project(actor, id, true, scope);
  }
  private async project(actor: ActorContext, id: string, includeMessages: boolean, scope?: AgentControlScope) {
    return this.db.transaction(
      async tx => {
        const [row] = await tx
          .select()
          .from(conversations)
          .where(and(this.scope(actor), eq(conversations.id, id)));
        if (!row) throw new AgentNotFoundError();
        return projectState(tx, row, includeMessages, scope);
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  async mutateControl<T>(
    actor: ActorContext,
    id: string,
    operation: (
      state: AgentState,
      emit: (type: string, runId: string | null, payload?: Record<string, unknown>) => void,
    ) => T | Promise<T>,
    scope: AgentControlScope = {},
  ) {
    return this.change(actor, id, operation, false, scope);
  }
  async mutate<T>(
    actor: ActorContext,
    id: string,
    operation: (
      state: AgentState,
      emit: (type: string, runId: string | null, payload?: Record<string, unknown>) => void,
    ) => T | Promise<T>,
    scope?: AgentControlScope,
  ) {
    return this.change(actor, id, operation, true, scope);
  }
  private async change<T>(
    actor: ActorContext,
    id: string,
    operation: (
      state: AgentState,
      emit: (type: string, runId: string | null, payload?: Record<string, unknown>) => void,
    ) => T | Promise<T>,
    includeMessages: boolean,
    scope?: AgentControlScope,
  ) {
    return this.db.transaction(async tx => {
      const row = await this.lock(tx, actor, id);
      // Freeze leases before projection so a concurrent renewal cannot be overwritten by stale recovery decisions.
      await tx
        .select({ id: agentRuns.id })
        .from(agentRuns)
        .where(scope ? controlRunFilter(tx, id, scope) : eq(agentRuns.conversationId, id))
        .orderBy(agentRuns.sequence)
        .for('update');
      const state = await projectState(tx, row, includeMessages, scope);
      const before = structuredClone(state);
      const events: AgentEvent[] = [];
      const result = await operation(state, (type, runId, payload = {}) =>
        events.push({ schemaVersion: 1, conversationId: id, runId, sequence: ++state.sequence, type, payload }),
      );
      if (!includeMessages && state.messages.length) throw new Error('Control mutations cannot write messages');
      if (!events.length && same(state, before)) return result;
      if (!same(referenceInputs(state), referenceInputs(before))) {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${actor.workspaceId}, 0))`);
        // References require all immutable message attachments and all unresolved previews,
        // but never unrelated completed run history. Overlay this transaction's pending changes.
        const references = await projectState(tx, row, true, {});
        const proposals = new Map(references.proposals.map(proposal => [proposal.id, proposal]));
        for (const proposal of state.proposals) proposals.set(proposal.id, proposal);
        const messages = new Map(references.messages.map(message => [message.id, message]));
        for (const message of state.messages) messages.set(message.id, message);
        await syncAgentAssetReferences(tx, actor.workspaceId, id, {
          ...references,
          proposals: [...proposals.values()],
          messages: [...messages.values()],
        });
      }
      const counters = { messageSequence: row.messageSequence, runSequence: row.runSequence };
      await persistState(tx, before, state, counters);
      const now = new Date();
      if (events.length) state.conversation.updatedAt = now.toISOString();
      const delta = changed(
        {
          title: row.title,
          archived: row.archived,
          sequence: row.sequence,
          updatedAt: row.updatedAt,
          messageSequence: row.messageSequence,
          runSequence: row.runSequence,
        },
        {
          title: state.conversation.title,
          archived: state.conversation.archived,
          sequence: state.sequence,
          updatedAt: new Date(state.conversation.updatedAt),
          ...counters,
        },
      );
      if (Object.keys(delta).length) await tx.update(conversations).set(delta).where(eq(conversations.id, id));
      if (events.length)
        await tx
          .insert(agentEvents)
          .values(events.map(({ schemaVersion: _version, ...event }) => ({ ...event, createdAt: now })));
      return result;
    });
  }
  async renewLease(actor: ActorContext, id: string, run: AgentRun): Promise<void> {
    // A single conditional UPDATE never reads history or contends on the workspace lock.
    const rows = await this.db
      .update(agentRuns)
      .set({ leaseExpiresAt: new Date(Date.now() + 30000) })
      .where(
        and(
          eq(agentRuns.conversationId, id),
          eq(agentRuns.id, run.id),
          eq(agentRuns.status, 'running'),
          eq(agentRuns.leaseOwner, run.leaseOwner),
          eq(agentRuns.fencingToken, run.fencingToken),
          gt(agentRuns.leaseExpiresAt, new Date()),
          sql`exists (select 1 from agent_conversations c where c.id = ${agentRuns.conversationId} and c.workspace_id = ${actor.workspaceId}::uuid and c.user_id = ${actor.userId}::uuid)`,
        ),
      )
      .returning({ id: agentRuns.id });
    if (!rows.length) throw new AgentConflictError('Run lease is no longer valid');
  }
  async emitRunEvent(
    actor: ActorContext,
    id: string,
    run: AgentRun,
    type: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await this.db.transaction(async tx => {
      await this.lock(tx, actor, id);
      await this.lease(tx, id, run);
      const now = new Date();
      if (type === 'model_status' || type === 'tool_status') {
        const spanId = String(payload.spanId ?? '');
        const [existing] = await tx
          .select()
          .from(agentRunSteps)
          .where(and(eq(agentRunSteps.runId, run.id), eq(agentRunSteps.spanId, spanId)));
        const step = existing
          ? { ...existing.payload, ...payload, updatedAt: now.toISOString() }
          : { type, ...payload, createdAt: now.toISOString() };
        if (existing)
          await tx
            .update(agentRunSteps)
            .set({ payload: step })
            .where(and(eq(agentRunSteps.runId, run.id), eq(agentRunSteps.spanId, spanId)));
        else {
          const [last] = await tx
            .select({ sequence: agentRunSteps.sequence })
            .from(agentRunSteps)
            .where(eq(agentRunSteps.runId, run.id))
            .orderBy(desc(agentRunSteps.sequence))
            .limit(1);
          await tx
            .insert(agentRunSteps)
            .values({ conversationId: id, runId: run.id, spanId, sequence: (last?.sequence ?? -1) + 1, payload: step });
        }
        // Aggregate usage inside SQL; do not assemble the run timeline or message history.
        await tx.execute(sql`update agent_runs set usage = totals.usage from (
          select jsonb_build_object('inputTokens', sum((payload->'usage'->>'inputTokens')::integer), 'outputTokens', sum((payload->'usage'->>'outputTokens')::integer), 'totalTokens', sum((payload->'usage'->>'totalTokens')::integer), 'cacheReadTokens', sum(coalesce((payload->'usage'->>'cacheReadTokens')::integer, 0)), 'cacheWriteTokens', sum(coalesce((payload->'usage'->>'cacheWriteTokens')::integer, 0))) as usage
          from agent_run_steps where run_id = ${run.id}::uuid and payload->>'type' = 'model_status' and payload->'usage' is not null having count(*) > 0
        ) totals where agent_runs.id = ${run.id}::uuid`);
      }
      const [counter] = await tx
        .update(conversations)
        .set({
          sequence: sql`${conversations.sequence} + 1`,
          updatedAt: now,
          ...(type === 'assistant_message' ? { messageSequence: sql`${conversations.messageSequence} + 1` } : {}),
        })
        .where(eq(conversations.id, id))
        .returning({ sequence: conversations.sequence, messageSequence: conversations.messageSequence });
      if (type === 'assistant_message')
        await tx.insert(agentMessages).values({
          id: randomUUID(),
          conversationId: id,
          runId: run.id,
          sequence: counter!.messageSequence,
          role: 'assistant',
          text: String(payload.text),
          createdAt: now,
        });
      await tx
        .insert(agentEvents)
        .values({ conversationId: id, runId: run.id, sequence: counter!.sequence, type, payload, createdAt: now });
    });
  }
  private async checkpointChain(tx: Transaction, id: string, leafId: string | null, includeMessages = true) {
    if (!leafId) return [];
    const result = await tx.execute<{
      id: string;
      message: unknown;
      depth: number;
      message_hash: string;
    }>(sql`with recursive chain as (
      select id, parent_id, message_hash, ${includeMessages ? sql`message,` : sql``} depth from agent_checkpoint_entries where conversation_id = ${id}::uuid and id = ${leafId}::uuid
      union all select e.id, e.parent_id, e.message_hash, ${includeMessages ? sql`e.message,` : sql``} e.depth from agent_checkpoint_entries e join chain c on c.parent_id = e.id where e.conversation_id = ${id}::uuid
    ) select id, message_hash, ${includeMessages ? sql`message,` : sql``} depth from chain order by depth`);
    return result.rows;
  }
  async saveCheckpoint(actor: ActorContext, id: string, run: AgentRun, messages: unknown[]): Promise<void> {
    if (JSON.stringify(messages).length > 1_000_000) throw new Error('checkpoint_too_large');
    await this.db.transaction(async tx => {
      await this.lock(tx, actor, id);
      const current = await this.lease(tx, id, run);
      const [checkpoint] = await tx
        .select({ leafId: agentCheckpoints.leafId })
        .from(agentCheckpoints)
        .innerJoin(agentRuns, eq(agentRuns.id, agentCheckpoints.runId))
        .where(and(eq(agentCheckpoints.conversationId, id), sql`${agentRuns.sequence} <= ${current.sequence}`))
        .orderBy(desc(agentRuns.sequence))
        .limit(1);
      const chain = await this.checkpointChain(tx, id, checkpoint?.leafId ?? null, false);
      const hashes = messages.map(checkpointHash);
      let prefix = 0;
      let parentId: string | null = null;
      while (prefix < chain.length && prefix < messages.length && chain[prefix]!.message_hash === hashes[prefix]) {
        parentId = chain[prefix]!.id;
        prefix++;
      }
      for (let index = prefix; index < messages.length; index++) {
        // Reuse a prior branch child, comparing JSONB values independent of key order.
        const [child] = await tx
          .select({ id: agentCheckpointEntries.id })
          .from(agentCheckpointEntries)
          .where(
            and(
              eq(agentCheckpointEntries.conversationId, id),
              parentId ? eq(agentCheckpointEntries.parentId, parentId) : isNull(agentCheckpointEntries.parentId),
              eq(agentCheckpointEntries.messageHash, hashes[index]!),
            ),
          )
          .limit(1);
        if (child) {
          parentId = child.id;
          continue;
        }
        const entryId = randomUUID();
        await tx.insert(agentCheckpointEntries).values({
          id: entryId,
          conversationId: id,
          parentId,
          depth: index,
          messageHash: hashes[index]!,
          message: messages[index],
        });
        parentId = entryId;
      }
      await tx
        .insert(agentCheckpoints)
        .values({ conversationId: id, runId: run.id, leafId: parentId })
        .onConflictDoUpdate({ target: agentCheckpoints.runId, set: { leafId: parentId } });
    });
  }
  async loadCheckpoint(actor: ActorContext, id: string, beforeRunId: string): Promise<unknown[]> {
    return this.db.transaction(
      async tx => {
        const [conversation] = await tx
          .select({ id: conversations.id })
          .from(conversations)
          .where(and(this.scope(actor), eq(conversations.id, id)));
        if (!conversation) throw new AgentNotFoundError();
        const [checkpoint] = await tx
          .select({ leafId: agentCheckpoints.leafId })
          .from(agentCheckpoints)
          .innerJoin(agentRuns, eq(agentRuns.id, agentCheckpoints.runId))
          .where(
            and(
              eq(agentCheckpoints.conversationId, id),
              sql`${agentRuns.sequence} < (select sequence from agent_runs where id = ${beforeRunId}::uuid and conversation_id = ${id}::uuid)`,
            ),
          )
          .orderBy(desc(agentRuns.sequence))
          .limit(1);
        return (await this.checkpointChain(tx, id, checkpoint?.leafId ?? null)).map(entry => entry.message);
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
  async events(actor: ActorContext, id: string, after: number) {
    const [state] = await this.db
      .select({ sequence: conversations.sequence })
      .from(conversations)
      .where(and(this.scope(actor), eq(conversations.id, id)));
    if (!state) throw new AgentNotFoundError();
    await this.db
      .delete(agentEvents)
      .where(and(eq(agentEvents.conversationId, id), lt(agentEvents.createdAt, new Date(Date.now() - 7 * 86400000))));
    const rows = await this.db
      .select()
      .from(agentEvents)
      .where(and(eq(agentEvents.conversationId, id), gt(agentEvents.sequence, after)))
      .orderBy(agentEvents.sequence)
      .limit(200);
    if ((rows[0] && rows[0].sequence > after + 1) || (!rows.length && state.sequence > after))
      return [
        {
          schemaVersion: 1 as const,
          conversationId: id,
          runId: null,
          sequence: state.sequence,
          type: 'snapshot_changed',
          payload: { reset: true },
        },
      ];
    return rows.map(({ createdAt: _createdAt, ...row }) => ({ schemaVersion: 1 as const, ...row }));
  }
  async remove(actor: ActorContext, id: string) {
    await this.db.transaction(async tx => {
      await this.lock(tx, actor, id);
      const [active] = await tx
        .select({ id: agentRuns.id })
        .from(agentRuns)
        .where(
          and(
            eq(agentRuns.conversationId, id),
            inArray(agentRuns.status, ['running', 'waiting_confirmation', 'queued']),
          ),
        )
        .limit(1);
      if (active) throw new AgentConflictError('Stop active runs before deleting');
      await tx.delete(conversations).where(eq(conversations.id, id));
    });
  }
  async authorize(actor: ActorContext, sessionId: string) {
    const rows = await this.db
      .select({ id: authSessions.id })
      .from(authSessions)
      .innerJoin(workspaceMembers, eq(workspaceMembers.userId, authSessions.userId))
      .where(
        and(
          eq(authSessions.id, sessionId),
          eq(authSessions.userId, actor.userId),
          isNull(authSessions.revokedAt),
          gt(authSessions.expiresAt, new Date()),
          eq(workspaceMembers.workspaceId, actor.workspaceId),
        ),
      );
    return rows.length > 0;
  }
  private async find(actor: ActorContext, table: typeof agentRuns | typeof agentProposals, id: string) {
    const [row] = await this.db
      .select({ id: conversations.id })
      .from(conversations)
      .innerJoin(table, eq(table.conversationId, conversations.id))
      .where(and(this.scope(actor), eq(table.id, id)));
    if (!row) throw new AgentNotFoundError();
    return row.id;
  }
  findRun(actor: ActorContext, id: string) {
    return this.find(actor, agentRuns, id);
  }
  findProposal(actor: ActorContext, id: string) {
    return this.find(actor, agentProposals, id);
  }
}
