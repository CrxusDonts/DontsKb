import {
  type CommitResult,
  type CommittedWrite,
  type Context,
  type Entry,
  type EntryScan,
  type EntryStructure,
  type ListElement,
  type ListReadOptions,
  prepareStorageCommit,
  resolveListReadOptions,
  type SessionStats,
  type Storage,
  type StorageBranchScan,
  type StoredValue,
  type UsageRow,
  type UsageScan,
  type Value,
  type ValueList,
  validateCommittedWrites,
  value,
  type Write,
} from '@earendil-works/pi-agent-core';
import type { Usage } from '@earendil-works/pi-ai';
import { and, asc, desc, eq, gt, gte, inArray, like, lt, lte, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import {
  agentPiEntries,
  agentPiListElements,
  agentPiSessions,
  agentPiUsage,
  agentPiValues,
  agentRuns,
} from '../../../db/schema';

export const PI_STORAGE_VERSION = 4;
export const PI_VERSION = '0.85.1';
export type PiStorageOwner = { runId: string; leaseOwner: string; fencingToken: number };
type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];

function emptyUsage(): Usage {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
}
function addUsage(a: Usage, b: Usage): Usage {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    ...(a.cacheWrite1h === undefined && b.cacheWrite1h === undefined
      ? {}
      : { cacheWrite1h: (a.cacheWrite1h ?? 0) + (b.cacheWrite1h ?? 0) }),
    ...(a.reasoning === undefined && b.reasoning === undefined
      ? {}
      : { reasoning: (a.reasoning ?? 0) + (b.reasoning ?? 0) }),
    totalTokens: a.totalTokens + b.totalTokens,
    cost: {
      input: a.cost.input + b.cost.input,
      output: a.cost.output + b.cost.output,
      cacheRead: a.cost.cacheRead + b.cost.cacheRead,
      cacheWrite: a.cost.cacheWrite + b.cost.cacheWrite,
      total: a.cost.total + b.cost.total,
    },
  };
}
export function advancePiStats(stats: SessionStats, writes: readonly CommittedWrite[]): SessionStats {
  let messageCount = stats.messageCount;
  let usage = stats.usage;
  for (const write of writes) {
    if (write.kind === 'entry' && write.type === 'message') messageCount++;
    if (write.kind === 'usage') usage = addUsage(usage, write.usage);
  }
  return { messageCount, usage };
}
function escapeLike(input: string) {
  return input.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

export class PiPostgresStorage implements Storage {
  private closed = false;
  private constructor(
    private readonly db: DatabaseClient,
    private readonly conversationId: string,
    private readonly owner: PiStorageOwner,
  ) {}

  static async open(
    db: DatabaseClient,
    conversationId: string,
    owner: PiStorageOwner,
    checkOwner: () => Promise<void>,
  ) {
    await checkOwner();
    const now = new Date();
    await db
      .insert(agentPiSessions)
      .values({
        conversationId,
        piVersion: PI_VERSION,
        storageVersion: PI_STORAGE_VERSION,
        nextSeq: 1,
        stats: { messageCount: 0, usage: emptyUsage() },
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
    const [metadata] = await db
      .select({ piVersion: agentPiSessions.piVersion, storageVersion: agentPiSessions.storageVersion })
      .from(agentPiSessions)
      .where(eq(agentPiSessions.conversationId, conversationId));
    if (!metadata || metadata.storageVersion !== PI_STORAGE_VERSION || metadata.piVersion !== PI_VERSION)
      throw new Error('Unsupported Pi session storage version');
    return new PiPostgresStorage(db, conversationId, owner);
  }

  async commit(writes: Write[], _context: Context): Promise<CommitResult> {
    this.assertOpen();
    const timestamp = Date.now();
    return this.db.transaction(async tx => {
      const [session] = await tx
        .select()
        .from(agentPiSessions)
        .where(eq(agentPiSessions.conversationId, this.conversationId))
        .for('update');
      if (!session) throw new Error('Pi session is unavailable');
      const [run] = await tx
        .select({
          leaseOwner: agentRuns.leaseOwner,
          leaseExpiresAt: agentRuns.leaseExpiresAt,
          fencingToken: agentRuns.fencingToken,
          status: agentRuns.status,
        })
        .from(agentRuns)
        .where(and(eq(agentRuns.conversationId, this.conversationId), eq(agentRuns.id, this.owner.runId)))
        .for('update');
      if (
        !run ||
        run.leaseOwner !== this.owner.leaseOwner ||
        run.fencingToken !== this.owner.fencingToken ||
        run.status !== 'running' ||
        run.leaseExpiresAt.getTime() <= Date.now()
      )
        throw new Error('Pi session writer lost ownership');
      const prepared = prepareStorageCommit(writes, session.nextSeq, timestamp);
      if (!prepared.writes.length) return { ...prepared.result, stats: session.stats as SessionStats };
      const ids = [
        ...new Set(
          prepared.writes.flatMap(write =>
            write.kind === 'entry'
              ? [write.id, ...(write.parentId ? [write.parentId] : [])]
              : write.kind === 'usage'
                ? [write.id]
                : [],
          ),
        ),
      ];
      const entries = ids.length
        ? await tx
            .select({ id: agentPiEntries.id })
            .from(agentPiEntries)
            .where(and(eq(agentPiEntries.conversationId, this.conversationId), inArray(agentPiEntries.id, ids)))
        : [];
      const usageRows = ids.length
        ? await tx
            .select({ id: agentPiUsage.id })
            .from(agentPiUsage)
            .where(and(eq(agentPiUsage.conversationId, this.conversationId), inArray(agentPiUsage.id, ids)))
        : [];
      const entryIds = new Set(entries.map(row => row.id));
      const usageIds = new Set(usageRows.map(row => row.id));
      validateCommittedWrites(prepared.writes, session.nextSeq, {
        hasEntryOrUsageId: id => entryIds.has(id) || usageIds.has(id),
        hasEntryId: id => entryIds.has(id),
      });
      for (const write of prepared.writes) await this.applyWrite(tx, write);
      const stats = advancePiStats(session.stats as SessionStats, prepared.writes);
      await tx
        .update(agentPiSessions)
        .set({ nextSeq: session.nextSeq + prepared.writes.length, stats, updatedAt: new Date(timestamp) })
        .where(eq(agentPiSessions.conversationId, this.conversationId));
      return { ...prepared.result, stats };
    });
  }

  private async applyWrite(tx: Transaction, write: CommittedWrite) {
    if (write.kind === 'entry') {
      const { kind: _kind, ...entry } = write;
      await tx.insert(agentPiEntries).values({
        conversationId: this.conversationId,
        id: entry.id,
        parentId: entry.parentId,
        seq: entry.seq,
        timestamp: entry.timestamp,
        type: entry.type,
        customType: entry.customType ?? null,
        payload: entry,
      });
    } else if (write.kind === 'usage') {
      await tx.insert(agentPiUsage).values({
        conversationId: this.conversationId,
        id: write.id,
        seq: write.seq,
        usage: write.usage,
        entryId: write.entryId ?? null,
        adjustment: write.adjustment,
        details: write.details ?? null,
      });
    } else if (write.kind === 'value') {
      const predicate = and(
        eq(agentPiValues.conversationId, this.conversationId),
        eq(agentPiValues.namespace, write.namespace),
        eq(agentPiValues.key, write.key),
      );
      if (write.op === 'delete') await tx.delete(agentPiValues).where(predicate);
      else
        await tx
          .insert(agentPiValues)
          .values({
            conversationId: this.conversationId,
            namespace: write.namespace,
            key: write.key,
            seq: write.seq,
            value: write.value,
          })
          .onConflictDoUpdate({
            target: [agentPiValues.conversationId, agentPiValues.namespace, agentPiValues.key],
            set: { seq: write.seq, value: write.value },
          });
    } else {
      const predicate = and(
        eq(agentPiListElements.conversationId, this.conversationId),
        eq(agentPiListElements.namespace, write.namespace),
        eq(agentPiListElements.key, write.key),
      );
      if (write.op === 'delete') await tx.delete(agentPiListElements).where(predicate);
      else
        await tx.insert(agentPiListElements).values({
          conversationId: this.conversationId,
          namespace: write.namespace,
          key: write.key,
          seq: write.seq,
          value: write.value,
        });
    }
  }

  async getEntries(ids: string[], _context: Context): Promise<Map<string, Entry>> {
    this.assertOpen();
    if (!ids.length) return new Map();
    const rows = await this.db
      .select({ id: agentPiEntries.id, payload: agentPiEntries.payload })
      .from(agentPiEntries)
      .where(and(eq(agentPiEntries.conversationId, this.conversationId), inArray(agentPiEntries.id, ids)));
    return new Map(rows.map(row => [row.id, row.payload as Entry]));
  }
  async getValue<T>(address: Value<T>, _context: Context): Promise<StoredValue<T> | undefined> {
    this.assertOpen();
    const [row] = await this.db
      .select({ seq: agentPiValues.seq, value: agentPiValues.value })
      .from(agentPiValues)
      .where(
        and(
          eq(agentPiValues.conversationId, this.conversationId),
          eq(agentPiValues.namespace, address.namespace),
          eq(agentPiValues.key, address.key),
        ),
      );
    return row ? { address, seq: row.seq, value: row.value as T } : undefined;
  }
  async scanValues<T>(prefix: Value<T>, _context: Context): Promise<StoredValue<T>[]> {
    this.assertOpen();
    const rows = await this.db
      .select({ key: agentPiValues.key, seq: agentPiValues.seq, value: agentPiValues.value })
      .from(agentPiValues)
      .where(
        and(
          eq(agentPiValues.conversationId, this.conversationId),
          eq(agentPiValues.namespace, prefix.namespace),
          like(agentPiValues.key, `${escapeLike(prefix.key)}%`),
        ),
      )
      .orderBy(asc(agentPiValues.key));
    return rows.map(row => ({ address: value(prefix.namespace, row.key), seq: row.seq, value: row.value as T }));
  }
  async readList<T>(
    address: ValueList<T>,
    options: ListReadOptions | undefined,
    _context: Context,
  ): Promise<ListElement<T>[]> {
    this.assertOpen();
    const resolved = resolveListReadOptions(options);
    const cursor = resolved.cursor
      ? resolved.order === 'asc'
        ? gt(agentPiListElements.seq, resolved.cursor.seq)
        : lt(agentPiListElements.seq, resolved.cursor.seq)
      : undefined;
    const rows = await this.db
      .select({ seq: agentPiListElements.seq, value: agentPiListElements.value })
      .from(agentPiListElements)
      .where(
        and(
          eq(agentPiListElements.conversationId, this.conversationId),
          eq(agentPiListElements.namespace, address.namespace),
          eq(agentPiListElements.key, address.key),
          cursor,
        ),
      )
      .orderBy(resolved.order === 'asc' ? asc(agentPiListElements.seq) : desc(agentPiListElements.seq))
      .limit(resolved.limit);
    return rows.map(row => ({ seq: row.seq, value: row.value as T }));
  }
  async scanBranch(query: StorageBranchScan, context: Context): Promise<Entry[]> {
    const structures = await this.scanBranchStructure(query, context);
    const entries = await this.getEntries(
      structures.map(entry => entry.id),
      context,
    );
    return structures.map(entry => entries.get(entry.id)).filter((entry): entry is Entry => entry !== undefined);
  }
  async scanBranchStructure(query: StorageBranchScan, context: Context): Promise<EntryStructure[]> {
    this.assertOpen();
    const newest = query.order !== 'oldestFirst';
    const maxDepth =
      newest &&
      query.limit !== undefined &&
      query.type === undefined &&
      query.customType === undefined &&
      query.cursor === undefined
        ? Math.max(0, query.limit - 1)
        : 9999;
    const stopAtId = newest && query.stopAtId ? sql`and child.id <> ${query.stopAtId}` : sql``;
    const stopAtType = newest && query.stopAtType ? sql`and child.type <> ${query.stopAtType}` : sql``;
    const result = await this.db.execute(sql`with recursive branch as (
      select id, parent_id, seq, timestamp, type, custom_type, 0 as depth
      from agent_pi_entries where conversation_id = ${this.conversationId} and id = ${query.start}
      union all
      select parent.id, parent.parent_id, parent.seq, parent.timestamp, parent.type, parent.custom_type, child.depth + 1
      from agent_pi_entries parent join branch child on parent.conversation_id = ${this.conversationId} and parent.id = child.parent_id
      where child.depth < ${maxDepth}
        ${stopAtId}
        ${stopAtType}
    ) select * from branch order by depth asc`);
    let path = result.rows.map(row => ({
      id: String(row.id),
      parentId: row.parent_id === null ? null : String(row.parent_id),
      seq: Number(row.seq),
      timestamp: Number(row.timestamp),
      type: row.type as EntryStructure['type'],
      ...(row.custom_type === null ? {} : { customType: String(row.custom_type) }),
    }));
    if (!path.length) throw new Error(`Unknown branch start: ${query.start}`);
    if (path.length === 10_000 && path.at(-1)?.parentId)
      throw new Error('Pi branch exceeds the bounded traversal limit');
    if (query.order === 'oldestFirst') path = path.reverse();
    const stop = path.findIndex(entry => entry.id === query.stopAtId || entry.type === query.stopAtType);
    if (stop >= 0) path = path.slice(0, stop + 1);
    const rows = path.filter(
      entry =>
        (query.type === undefined || entry.type === query.type) &&
        (query.customType === undefined || entry.customType === query.customType) &&
        (query.cursor === undefined ||
          (query.order === 'oldestFirst' ? entry.seq > query.cursor.seq : entry.seq < query.cursor.seq)),
    );
    return query.limit === undefined ? rows : rows.slice(0, Math.max(0, query.limit));
  }
  async scanEntries(query: EntryScan, _context: Context): Promise<Entry[]> {
    this.assertOpen();
    const request = this.db
      .select({ payload: agentPiEntries.payload })
      .from(agentPiEntries)
      .where(
        and(
          eq(agentPiEntries.conversationId, this.conversationId),
          query.type === undefined ? undefined : eq(agentPiEntries.type, query.type),
          query.customType === undefined ? undefined : eq(agentPiEntries.customType, query.customType),
          query.fromSeq === undefined ? undefined : gte(agentPiEntries.seq, query.fromSeq),
          query.toSeq === undefined ? undefined : lte(agentPiEntries.seq, query.toSeq),
        ),
      )
      .orderBy(query.order === 'desc' ? desc(agentPiEntries.seq) : asc(agentPiEntries.seq));
    const rows = query.limit === undefined ? await request : await request.limit(query.limit);
    return rows.map(row => row.payload as Entry);
  }
  async scanUsage(query: UsageScan, _context: Context): Promise<UsageRow[]> {
    this.assertOpen();
    const request = this.db
      .select()
      .from(agentPiUsage)
      .where(
        and(
          eq(agentPiUsage.conversationId, this.conversationId),
          query.fromSeq === undefined ? undefined : gte(agentPiUsage.seq, query.fromSeq),
          query.toSeq === undefined ? undefined : lte(agentPiUsage.seq, query.toSeq),
        ),
      )
      .orderBy(query.order === 'desc' ? desc(agentPiUsage.seq) : asc(agentPiUsage.seq));
    const rows = query.limit === undefined ? await request : await request.limit(query.limit);
    return rows.map(row => ({
      id: row.id,
      seq: row.seq,
      usage: row.usage as Usage,
      ...(row.entryId === null ? {} : { entryId: row.entryId }),
      adjustment: row.adjustment,
      ...(row.details === null ? {} : { details: row.details as NonNullable<UsageRow['details']> }),
    }));
  }
  async getStats(_context: Context): Promise<SessionStats> {
    this.assertOpen();
    const [row] = await this.db
      .select({ stats: agentPiSessions.stats })
      .from(agentPiSessions)
      .where(eq(agentPiSessions.conversationId, this.conversationId));
    if (!row) throw new Error('Pi session is unavailable');
    return row.stats as SessionStats;
  }
  async close(_context: Context) {
    this.closed = true;
  }
  private assertOpen() {
    if (this.closed) throw new Error('Pi session storage is closed');
  }
}
