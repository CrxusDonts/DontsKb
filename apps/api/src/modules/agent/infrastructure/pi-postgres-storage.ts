import { Logger } from '@nestjs/common';
import type { Context } from '@earendil-works/chord';
import { type Id, MemoryStorage, type Seq, type Storage, type StorageWrite } from '@earendil-works/pi-durable';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { agentPiDurableCommits, agentPiDurableSessions, agentRuns } from '../../../db/schema';

const replayLogger = new Logger('PiStorageReplay');
export type PiReplayMetrics = { commits: number; bytes: number; durationMs: number };

export const PI_STORAGE_VERSION = 1;
export const PI_VERSION = '1.0.4';
export type PiStorageOwner = { runId: string; leaseOwner: string; fencingToken: number };
type Transaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];

/** Rebuild only committed state and reject incomplete or inconsistent journals. */
export function restorePiStorage(
  commits: readonly { seq: number; writes: readonly StorageWrite[] }[],
  lastCommitSeq: number,
): MemoryStorage {
  const memory = new MemoryStorage();
  let previousSeq = 0;
  for (const commit of commits) {
    if (commit.seq !== previousSeq + 1) throw new Error('Pi durable commit journal is incomplete');
    memory.prepareCommit(commit.writes, commit.seq as Seq).apply();
    previousSeq = commit.seq;
  }
  if (previousSeq !== lastCommitSeq) throw new Error('Pi durable commit journal does not match metadata');
  return memory;
}

/** Lossless JSON-text PostgreSQL commit journal with Pi's official typed storage projection. */
export class PiPostgresStorage implements Storage {
  private closed = false;
  private poisoned = false;
  private commitLine: Promise<unknown> = Promise.resolve();
  readonly conversation: Storage['conversation'];
  readonly scanConversations: Storage['scanConversations'];
  readonly entry: Storage['entry'];
  readonly findLatestHeadMarker: Storage['findLatestHeadMarker'];
  readonly scanEntries: Storage['scanEntries'];
  readonly task: Storage['task'];
  readonly scanTasks: Storage['scanTasks'];
  readonly submission: Storage['submission'];
  readonly scanSubmissions: Storage['scanSubmissions'];
  readonly submissionByRequest: Storage['submissionByRequest'];
  readonly findDocument: Storage['findDocument'];
  readonly document: Storage['document'];
  readonly scanDocuments: Storage['scanDocuments'];

  private constructor(
    private readonly db: DatabaseClient,
    private readonly conversationId: string,
    private readonly owner: PiStorageOwner,
    private readonly memory: MemoryStorage,
    private lastCommitSeq: number,
  ) {
    this.conversation = this.guardRead(memory.conversation.bind(memory));
    this.scanConversations = this.guardRead(memory.scanConversations.bind(memory));
    this.entry = this.guardRead(memory.entry.bind(memory));
    this.findLatestHeadMarker = this.guardRead(memory.findLatestHeadMarker.bind(memory));
    this.scanEntries = this.guardRead(memory.scanEntries.bind(memory));
    this.task = this.guardRead(memory.task.bind(memory));
    this.scanTasks = this.guardRead(memory.scanTasks.bind(memory));
    this.submission = this.guardRead(memory.submission.bind(memory));
    this.scanSubmissions = this.guardRead(memory.scanSubmissions.bind(memory));
    this.submissionByRequest = this.guardRead(memory.submissionByRequest.bind(memory));
    this.findDocument = this.guardRead(memory.findDocument.bind(memory));
    this.document = this.guardRead(memory.document.bind(memory));
    this.scanDocuments = this.guardRead(memory.scanDocuments.bind(memory));
  }

  static async open(
    db: DatabaseClient,
    conversationId: string,
    owner: PiStorageOwner,
    checkOwner: () => Promise<void>,
    observe: (metrics: PiReplayMetrics) => void = metrics => replayLogger.log(metrics),
  ) {
    const started = performance.now();
    await checkOwner();
    const restored = await db.transaction(async tx => {
      await PiPostgresStorage.checkOwnership(tx, conversationId, owner);
      const now = new Date();
      await tx
        .insert(agentPiDurableSessions)
        .values({
          conversationId,
          piVersion: PI_VERSION,
          storageVersion: PI_STORAGE_VERSION,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
      const [session] = await tx
        .select()
        .from(agentPiDurableSessions)
        .where(eq(agentPiDurableSessions.conversationId, conversationId))
        .for('update');
      if (!session || session.piVersion !== PI_VERSION || session.storageVersion !== PI_STORAGE_VERSION)
        throw new Error('Unsupported Pi durable storage version');
      const commits = await tx
        .select()
        .from(agentPiDurableCommits)
        .where(eq(agentPiDurableCommits.conversationId, conversationId))
        .orderBy(asc(agentPiDurableCommits.seq));
      return {
        memory: restorePiStorage(
          commits.map(commit => ({ seq: commit.seq, writes: JSON.parse(commit.writes) as StorageWrite[] })),
          session.lastCommitSeq,
        ),
        lastCommitSeq: session.lastCommitSeq,
        commits: commits.length,
        bytes: commits.reduce((sum, commit) => sum + Buffer.byteLength(commit.writes, 'utf8'), 0),
      };
    });
    // One fixed-size numeric observation per open. No IDs, journal text or credentials.
    try {
      observe({
        commits: restored.commits,
        bytes: restored.bytes,
        durationMs: Math.max(0, performance.now() - started),
      });
    } catch {
      /* Telemetry must not change storage semantics. */
    }
    return new PiPostgresStorage(db, conversationId, owner, restored.memory, restored.lastCommitSeq);
  }

  commit(writes: readonly StorageWrite[], _context: Context): Promise<Seq> {
    const committed = this.commitLine.then(() => this.commitOnLine(writes));
    this.commitLine = committed.catch(() => undefined);
    return committed;
  }

  private async commitOnLine(writes: readonly StorageWrite[]): Promise<Seq> {
    this.assertOpen();
    const prepared = this.memory.prepareCommit(writes, (this.lastCommitSeq + 1) as Seq);
    try {
      await this.db.transaction(async tx => {
        await PiPostgresStorage.checkOwnership(tx, this.conversationId, this.owner);
        const [metadata] = await tx
          .select()
          .from(agentPiDurableSessions)
          .where(eq(agentPiDurableSessions.conversationId, this.conversationId))
          .for('update');
        if (!metadata || metadata.lastCommitSeq !== this.lastCommitSeq)
          throw new Error('Pi durable storage writer is stale');
        const now = new Date();
        await tx.insert(agentPiDurableCommits).values({
          conversationId: this.conversationId,
          seq: prepared.seq,
          writes: JSON.stringify(prepared.writes),
          createdAt: now,
        });
        const maxId = prepared.writes.reduce((maximum, write) => {
          if (write.type === 'document.change' || write.type === 'document.retire') return maximum;
          const id =
            write.type === 'document.create' || write.type === 'document.copy' ? write.record.id : write.value.id;
          return Math.max(maximum, id);
        }, 1);
        await tx
          .update(agentPiDurableSessions)
          .set({
            lastCommitSeq: prepared.seq,
            nextId: Math.max(metadata.nextId, maxId + 1),
            updatedAt: now,
          })
          .where(eq(agentPiDurableSessions.conversationId, this.conversationId));
      });
    } catch (error) {
      // A connection failure can have an unknown commit outcome. Reopen from PostgreSQL before further work.
      this.poisoned = true;
      throw error;
    }
    prepared.apply();
    this.lastCommitSeq = prepared.seq;
    return prepared.seq;
  }

  async mintId<I extends Id<string>>(): Promise<I> {
    this.assertOpen();
    return this.db.transaction(async tx => {
      await PiPostgresStorage.checkOwnership(tx, this.conversationId, this.owner);
      const [session] = await tx
        .select({ nextId: agentPiDurableSessions.nextId })
        .from(agentPiDurableSessions)
        .where(eq(agentPiDurableSessions.conversationId, this.conversationId))
        .for('update');
      if (
        !session ||
        !Number.isSafeInteger(session.nextId) ||
        session.nextId < 2 ||
        !Number.isSafeInteger(session.nextId + 1)
      )
        throw new Error('Pi durable ID space is exhausted');
      await tx
        .update(agentPiDurableSessions)
        .set({ nextId: sql`${agentPiDurableSessions.nextId} + 1` })
        .where(eq(agentPiDurableSessions.conversationId, this.conversationId));
      return session.nextId as I;
    });
  }

  async close(context: Context) {
    await this.commitLine;
    this.closed = true;
    await this.memory.close(context);
  }

  private static async checkOwnership(tx: Transaction, conversationId: string, owner: PiStorageOwner) {
    const [run] = await tx
      .select({
        leaseOwner: agentRuns.leaseOwner,
        leaseExpiresAt: agentRuns.leaseExpiresAt,
        fencingToken: agentRuns.fencingToken,
        status: agentRuns.status,
      })
      .from(agentRuns)
      .where(and(eq(agentRuns.conversationId, conversationId), eq(agentRuns.id, owner.runId)))
      .for('update');
    if (
      !run ||
      run.leaseOwner !== owner.leaseOwner ||
      run.fencingToken !== owner.fencingToken ||
      run.status !== 'running' ||
      run.leaseExpiresAt.getTime() <= Date.now()
    )
      throw new Error('Pi durable writer lost ownership');
  }

  private guardRead<Read extends (...args: never[]) => Promise<unknown>>(read: Read): Read {
    return new Proxy(read, {
      apply: async (target, receiver, args) => {
        this.assertOpen();
        return Reflect.apply(target, receiver, args);
      },
    });
  }

  private assertOpen() {
    if (this.closed) throw new Error('Pi durable storage is closed');
    if (this.poisoned) throw new Error('Pi durable storage must be reopened');
  }
}
