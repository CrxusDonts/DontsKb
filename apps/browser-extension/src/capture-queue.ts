import { type CaptureReceipt, type CreateCaptureInput, type Identity, SdkError } from '@dontskb/sdk/browser';
import { type ExclusiveLock, type StorageArea, TrustedStorage } from './storage';
export interface CaptureJob {
  id: string;
  clientOperationId: string;
  input: CreateCaptureInput;
  /** A saved request can never migrate to a different configured server. */
  server: string;
  owner: Identity | null;
  state: 'queued' | 'sending' | 'succeeded' | 'failed' | 'unknown';
  receipt?: CaptureReceipt;
  errorCode?: string;
  updatedAt: string;
  attempts: number;
  nextAttemptAt: number;
}
interface QueueState {
  version: 1;
  epoch: number;
  jobs: CaptureJob[];
}
export type QueueSender = {
  server: string;
  identity: Identity;
  isCurrent?(): boolean;
  send(input: CreateCaptureInput): Promise<CaptureReceipt>;
};
export class CaptureQueue {
  private storage: TrustedStorage;
  constructor(
    local: StorageArea,
    private lock: ExclusiveLock,
    private now = Date.now,
  ) {
    this.storage = new TrustedStorage(local);
  }
  private async read(): Promise<QueueState> {
    const value = await this.storage.get<QueueState>('captureQueue');
    if (value && value.version !== 1) throw new Error('QUEUE_VERSION_UNSUPPORTED');
    return value ?? { version: 1, epoch: 0, jobs: [] };
  }
  private mutate<T>(fn: (state: QueueState) => T) {
    return this.lock('queue-storage', async () => {
      const state = await this.read();
      const result = fn(state);
      await this.storage.set('captureQueue', state);
      return structuredClone(result);
    });
  }
  async enqueue(input: CreateCaptureInput, server: string, owner: Identity | null = null): Promise<CaptureJob> {
    return this.mutate(state => {
      const existing = state.jobs.find(
        job => job.clientOperationId === input.clientOperationId && job.server === server,
      );
      if (existing) {
        if (JSON.stringify(existing.input) !== JSON.stringify(input)) throw new Error('OPERATION_CONFLICT');
        return existing;
      }
      if (state.jobs.length >= 200) {
        const oldest = state.jobs.findIndex(job => job.state === 'succeeded');
        if (oldest < 0) throw new Error('QUEUE_FULL');
        state.jobs.splice(oldest, 1);
      }
      const job: CaptureJob = {
        id: crypto.randomUUID(),
        clientOperationId: input.clientOperationId,
        input: structuredClone(input),
        server,
        owner: structuredClone(owner),
        state: 'queued',
        attempts: 0,
        nextAttemptAt: 0,
        updatedAt: new Date(this.now()).toISOString(),
      };
      state.jobs.push(job);
      return job;
    });
  }
  async get(id: string) {
    return (await this.read()).jobs.find(job => job.id === id) ?? null;
  }
  async recent(server: string, owner: Identity | null) {
    return (await this.read()).jobs
      .filter(
        job =>
          job.server === server &&
          (!job.owner || (owner && job.owner.userId === owner.userId && job.owner.workspaceId === owner.workspaceId)),
      )
      .slice(-200)
      .reverse();
  }
  async prepareRetry(id: string, sender: QueueSender | null) {
    if (!sender || sender.isCurrent?.() === false) throw new Error('LOGIN_REQUIRED');
    await this.mutate(state => {
      const job = state.jobs.find(candidate => candidate.id === id);
      if (!job) throw new Error('JOB_NOT_FOUND');
      if (
        job.server !== sender.server ||
        (job.owner &&
          (job.owner.userId !== sender.identity.userId || job.owner.workspaceId !== sender.identity.workspaceId))
      )
        throw new Error('JOB_ACCOUNT_MISMATCH');
      job.owner ??= structuredClone(sender.identity);
      if (job.state === 'failed' || job.state === 'unknown' || job.state === 'queued') {
        job.state = 'queued';
        job.nextAttemptAt = 0;
        job.attempts = 0;
        delete job.errorCode;
      }
    });
  }
  async retry(id: string, sender: QueueSender | null) {
    await this.prepareRetry(id, sender);
    await this.run(sender, true, id);
    return this.get(id);
  }
  async pendingCount() {
    return (await this.read()).jobs.filter(job => ['queued', 'unknown', 'sending'].includes(job.state)).length;
  }
  /** Logout invalidates all outstanding responses without deleting recoverable source data. */
  async invalidate() {
    await this.mutate(state => {
      state.epoch += 1;
      for (const job of state.jobs)
        if (job.state === 'sending') {
          job.state = 'unknown';
          job.errorCode = 'OUTCOME_UNKNOWN';
        }
    });
  }
  async run(sender: QueueSender | null, force = false, onlyId?: string) {
    if (!sender || sender.isCurrent?.() === false) return;
    await this.lock('queue-worker', async () => {
      // Acquiring this lock proves any prior worker is gone. A persisted sending
      // request may have committed remotely, so replay only its frozen operation.
      const snapshot = await this.mutate(state => {
        for (const job of state.jobs) if (job.state === 'sending') job.state = 'unknown';
        return {
          epoch: state.epoch,
          ids: state.jobs
            .filter(
              job =>
                (!onlyId || job.id === onlyId) &&
                job.server === sender.server &&
                (!job.owner ||
                  (job.owner.userId === sender.identity.userId &&
                    job.owner.workspaceId === sender.identity.workspaceId)) &&
                ['queued', 'unknown'].includes(job.state) &&
                (force || (job.attempts < 3 && job.nextAttemptAt <= this.now())),
            )
            .slice(0, 5)
            .map(job => job.id),
        };
      });
      for (const id of snapshot.ids) {
        const claimed = await this.mutate(state => {
          const job = state.jobs.find(job => job.id === id);
          if (!job || state.epoch !== snapshot.epoch || sender.isCurrent?.() === false) return null;
          job.owner ??= structuredClone(sender.identity);
          job.state = 'sending';
          job.attempts += 1;
          return job;
        });
        if (!claimed || sender.isCurrent?.() === false) break;
        let receipt: CaptureReceipt | undefined;
        let state: CaptureJob['state'] = 'succeeded';
        let errorCode: string | undefined;
        try {
          receipt = await sender.send(structuredClone(claimed.input));
        } catch (error) {
          const denied =
            error instanceof SdkError &&
            (['session_required', 'session_recovery_required'].includes(error.kind) || error.status === 401);
          const rejected = error instanceof SdkError && [400, 403, 413, 422].includes(error.status ?? 0);
          state = denied
            ? 'queued'
            : rejected || (error instanceof SdkError && error.kind === 'idempotency_conflict')
              ? 'failed'
              : 'unknown';
          errorCode = denied
            ? 'LOGIN_REQUIRED'
            : rejected
              ? 'CAPTURE_REJECTED'
              : state === 'failed'
                ? 'OPERATION_CONFLICT'
                : 'OUTCOME_UNKNOWN';
        }
        await this.mutate(data => {
          const job = data.jobs.find(candidate => candidate.id === id);
          if (!job || data.epoch !== snapshot.epoch || job.state !== 'sending' || sender.isCurrent?.() === false)
            return;
          job.state = state;
          job.updatedAt = new Date(this.now()).toISOString();
          if (receipt) job.receipt = receipt;
          if (errorCode) job.errorCode = errorCode;
          else delete job.errorCode;
          if (state === 'queued') job.attempts = 0;
          job.nextAttemptAt = this.now() + 30_000 * 2 ** Math.min(job.attempts, 3);
        });
        if (state === 'queued') break;
      }
    });
  }
}
