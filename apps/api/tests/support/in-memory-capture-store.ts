import type { ActorContext } from '@dontskb/shared';
import type {
  CaptureListQuery,
  CaptureMutation,
  CaptureReceipt,
  CaptureStore,
} from '../../src/modules/captures/application/capture-ports';
import {
  CaptureNotFoundError,
  CaptureOperationConflictError,
  CaptureRevisionConflictError,
  captureReceipt,
} from '../../src/modules/captures/application/capture-service';
import type { Capture } from '../../src/modules/captures/domain/capture';

export class InMemoryCaptureStore implements CaptureStore {
  readonly records = new Map<string, { capture: Capture; requestHash: string; receipt: CaptureReceipt }>();
  constructor(readonly actor: ActorContext) {}
  async isMember(actor: ActorContext) {
    return actor.userId === this.actor.userId && actor.workspaceId === this.actor.workspaceId;
  }
  async findById(workspaceId: string, id: string) {
    const result = this.records.get(id);
    return result?.capture.workspaceId === workspaceId ? result.capture : null;
  }
  async findByClientOperationId(workspaceId: string, actorId: string, operationId: string) {
    return (
      [...this.records.values()].find(
        ({ capture }) =>
          capture.workspaceId === workspaceId &&
          capture.actorId === actorId &&
          capture.clientOperationId === operationId,
      ) ?? null
    );
  }
  async create(capture: Capture, requestHash: string, _assetIds: readonly string[]) {
    const previous = await this.findByClientOperationId(
      capture.workspaceId,
      capture.actorId,
      capture.clientOperationId,
    );
    if (previous) {
      if (previous.requestHash !== requestHash) throw new CaptureOperationConflictError();
      return { receipt: previous.receipt, created: false };
    }
    const receipt = captureReceipt(capture);
    this.records.set(capture.id, { capture, requestHash, receipt });
    return { receipt, created: true };
  }
  async assetIds(_workspaceId: string, _id: string) {
    return [];
  }
  async list(actor: ActorContext, query: CaptureListQuery) {
    return [...this.records.values()]
      .map(r => r.capture)
      .filter(
        c =>
          c.workspaceId === actor.workspaceId &&
          c.actorId === actor.userId &&
          !!c.trashedAt === query.trashed &&
          (!query.kind || c.kind === query.kind) &&
          (!query.source || c.source === query.source) &&
          (!query.query || c.rawText.includes(query.query)),
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
      .filter(
        c =>
          !query.cursor ||
          c.createdAt < query.cursor.createdAt ||
          (c.createdAt.getTime() === query.cursor.createdAt.getTime() && c.id < query.cursor.captureId),
      )
      .slice(0, query.limit);
  }
  async update(actor: ActorContext, id: string, baseRevision: number, mutation: CaptureMutation) {
    const record = this.records.get(id);
    if (!record || record.capture.workspaceId !== actor.workspaceId || record.capture.actorId !== actor.userId)
      throw new CaptureNotFoundError();
    if (record.capture.revision !== baseRevision) throw new CaptureRevisionConflictError();
    record.capture = { ...record.capture, ...mutation, revision: baseRevision + 1 };
    return captureReceipt(record.capture, record.receipt.duplicateUrl);
  }
  async save(capture: Capture, requestHash: string) {
    await this.create(capture, requestHash, []);
  }
}
