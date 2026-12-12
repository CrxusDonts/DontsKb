import { createEmptyDocument } from '@dontskb/editor';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DocumentDraft } from '../../../../src/features/documents/editing/draft-store';
import { deferred, type Deferred } from '../../../support/deferred';
import { MemoryDraftRepository } from '../../../support/memory-draft-repository';
import {
  DocumentConflictError,
  SaveController,
  type DocumentSaveApi,
  type DocumentUpdate,
  type DocumentUpdateResult,
} from '../../../../src/features/documents/editing/save-controller';

const documentA = createEmptyDocument('block-a');
const documentB = createEmptyDocument('block-b');
const documentC = createEmptyDocument('block-c');

class PausingRebaseDraftStore extends MemoryDraftRepository {
  readonly rebaseStarted = deferred<void>();
  readonly resumeRebase = deferred<void>();

  override async rebase(documentId: string, draftRevision: string, baseRevision: number): Promise<boolean> {
    this.rebaseStarted.resolve();
    await this.resumeRebase.promise;
    return super.rebase(documentId, draftRevision, baseRevision);
  }
}

async function editAndPersist(controller: SaveController, content: ReturnType<typeof createEmptyDocument>) {
  const edited = controller.edit(content);
  await vi.advanceTimersByTimeAsync(0);
  await edited;
}

class RecordingDocumentApi implements DocumentSaveApi {
  readonly updates: DocumentUpdate[] = [];
  private revision: number;

  constructor({ revision }: { revision: number }) {
    this.revision = revision;
  }

  async updateDocument(update: DocumentUpdate): Promise<DocumentUpdateResult> {
    this.updates.push(update);
    this.revision += 1;
    return { revision: this.revision };
  }
}

class DeferredDocumentApi implements DocumentSaveApi {
  readonly updates: DocumentUpdate[] = [];
  readonly responses: Deferred<DocumentUpdateResult>[] = [];
  activeRequests = 0;
  maxActiveRequests = 0;

  async updateDocument(update: DocumentUpdate): Promise<DocumentUpdateResult> {
    this.updates.push(update);
    this.activeRequests += 1;
    this.maxActiveRequests = Math.max(this.maxActiveRequests, this.activeRequests);
    const response = deferred<DocumentUpdateResult>();
    this.responses.push(response);
    try {
      return await response.promise;
    } finally {
      this.activeRequests -= 1;
    }
  }
}

class ConflictDocumentApi implements DocumentSaveApi {
  async updateDocument(_update: DocumentUpdate): Promise<DocumentUpdateResult> {
    throw new DocumentConflictError();
  }
}

class OfflineDocumentApi implements DocumentSaveApi {
  async updateDocument(_update: DocumentUpdate): Promise<DocumentUpdateResult> {
    throw new TypeError('Failed to fetch');
  }
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(async () => {
  vi.useRealTimers();
});

describe('SaveController', () => {
  it('preserves the newest draft when editing races with a move acknowledgement rebase', async () => {
    const api = new RecordingDocumentApi({ revision: 4 });
    const drafts = new PausingRebaseDraftStore();
    const controller = new SaveController({ documentId: 'doc-1', revision: 3, api, drafts });
    const response = deferred<DocumentUpdateResult>();
    const moving = controller.mutateRevision(() => response.promise);
    await vi.advanceTimersByTimeAsync(0);
    await editAndPersist(controller, documentB);
    await vi.advanceTimersByTimeAsync(800);
    expect(api.updates).toEqual([]);

    response.resolve({ revision: 4 });
    await drafts.rebaseStarted.promise;
    await editAndPersist(controller, documentC);
    drafts.resumeRebase.resolve();
    await moving;

    expect(await drafts.get('doc-1')).toMatchObject({ content: documentC, baseRevision: 4 });
    await controller.flush();
    expect(api.updates).toEqual([{ documentId: 'doc-1', baseRevision: 4, content: documentC }]);
    expect(controller.state()).toEqual({ status: 'saved', revision: 5 });
    expect(await drafts.get('doc-1')).toBeUndefined();
  });

  it('keeps a draft whose move acknowledgement cannot be rebased and retries storage at the new revision', async () => {
    const api = new RecordingDocumentApi({ revision: 4 });
    const drafts = new MemoryDraftRepository();
    const rebase = vi.spyOn(drafts, 'rebase').mockRejectedValueOnce(new Error('storage unavailable'));
    const controller = new SaveController({ documentId: 'doc-1', revision: 3, api, drafts });
    const response = deferred<DocumentUpdateResult>();
    const moving = controller.mutateRevision(() => response.promise);
    await vi.advanceTimersByTimeAsync(0);
    await editAndPersist(controller, documentB);
    response.resolve({ revision: 4 });
    await moving;

    expect(controller.state()).toEqual({ status: 'storage-error', revision: 4 });
    expect(controller.hasUnprotectedChanges()).toBe(true);
    expect(await drafts.get('doc-1')).toMatchObject({ content: documentB, baseRevision: 3 });
    await controller.flush();
    expect(api.updates).toEqual([]);

    rebase.mockRestore();
    await controller.retryDraftStorage();
    expect(await drafts.get('doc-1')).toMatchObject({ content: documentB, baseRevision: 4 });
    await controller.flush();
    expect(api.updates).toEqual([{ documentId: 'doc-1', baseRevision: 4, content: documentB }]);
  });

  it('does not move after a failed pre-move flush and preserves the draft', async () => {
    const drafts = new MemoryDraftRepository();
    const controller = new SaveController({ documentId: 'doc-1', revision: 3, api: new OfflineDocumentApi(), drafts });
    await editAndPersist(controller, documentA);
    let moved = false;

    await expect(
      controller.mutateRevision(async () => {
        moved = true;
        return { revision: 4 };
      }),
    ).rejects.toThrow('Save the current document before moving it.');

    expect(moved).toBe(false);
    expect(await drafts.get('doc-1')).toMatchObject({ content: documentA, baseRevision: 3 });
    expect(controller.state()).toEqual({ status: 'offline', revision: 3 });
  });

  it('does not start the idle timer until the draft write is durable', async () => {
    const api = new RecordingDocumentApi({ revision: 3 });
    const storedDrafts = new MemoryDraftRepository();
    let releaseWrite!: () => void;
    const writeGate = new Promise<void>(resolve => {
      releaseWrite = resolve;
    });
    const drafts = {
      put: async (draft: DocumentDraft) => {
        await writeGate;
        await storedDrafts.put(draft);
      },
      delete: (documentId: string, draftRevision: string) => storedDrafts.delete(documentId, draftRevision),
      rebase: (documentId: string, draftRevision: string, baseRevision: number) =>
        storedDrafts.rebase(documentId, draftRevision, baseRevision),
    };
    const controller = new SaveController({ documentId: 'doc-1', revision: 3, api, drafts, delayMs: 800 });

    const editing = controller.edit(documentA);
    await vi.advanceTimersByTimeAsync(800);
    expect(api.updates).toHaveLength(0);
    expect(await storedDrafts.get('doc-1')).toBeUndefined();

    releaseWrite();
    await editing;
    expect(await storedDrafts.get('doc-1')).toMatchObject({ content: documentA, baseRevision: 3 });
    await vi.advanceTimersByTimeAsync(799);
    expect(api.updates).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(api.updates).toHaveLength(1);
  });

  it('skips obsolete queued drafts and flushes the latest edit after the active write', async () => {
    const drafts = new MemoryDraftRepository();
    const api = new RecordingDocumentApi({ revision: 3 });
    const blocked = deferred<void>();
    const put = drafts.put.bind(drafts);
    const writes = vi.spyOn(drafts, 'put').mockImplementation(async draft => {
      if (draft.content === documentA) await blocked.promise;
      await put(draft);
    });
    const controller = new SaveController({ documentId: 'doc-1', revision: 3, api, drafts });
    const first = controller.edit(documentA);
    await Promise.resolve();
    const obsolete = controller.edit(documentB);
    const flushed = controller.flush();
    const latest = controller.edit(documentC);
    expect(controller.hasUnprotectedChanges()).toBe(true);
    expect(api.updates).toHaveLength(0);
    blocked.resolve();
    await Promise.all([first, obsolete, latest, flushed]);
    expect(writes.mock.calls.map(([draft]) => draft.content)).toEqual([documentA, documentC]);
    expect(api.updates).toEqual([{ documentId: 'doc-1', baseRevision: 3, content: documentC }]);
    expect(controller.state().status).toBe('saved');
  });

  it('retains leave protection when the newest queued draft fails after obsolete edits are skipped', async () => {
    const drafts = new MemoryDraftRepository();
    const api = new RecordingDocumentApi({ revision: 3 });
    const blocked = deferred<void>();
    const put = drafts.put.bind(drafts);
    let failLatest = true;
    vi.spyOn(drafts, 'put').mockImplementation(async draft => {
      if (draft.content === documentA) await blocked.promise;
      if (draft.content === documentC && failLatest) throw new Error('disk unavailable');
      await put(draft);
    });
    const controller = new SaveController({ documentId: 'doc-1', revision: 3, api, drafts });
    const first = controller.edit(documentA);
    await Promise.resolve();
    const obsolete = controller.edit(documentB);
    const latest = controller.edit(documentC);
    const flushed = controller.flush();
    blocked.resolve();
    await Promise.all([first, obsolete, latest, flushed]);
    expect(api.updates).toHaveLength(0);
    expect(controller.hasUnprotectedChanges()).toBe(true);
    expect(controller.state().status).toBe('storage-error');
    expect(await drafts.get('doc-1')).toMatchObject({ content: documentA });
    failLatest = false;
    await controller.retryDraftStorage();
    await controller.flush();
    expect(api.updates[0]?.content).toEqual(documentC);
    expect(controller.hasUnprotectedChanges()).toBe(false);
  });

  it('persists and coalesces edits before saving the newest content after 800ms idle', async () => {
    const api = new RecordingDocumentApi({ revision: 3 });
    const drafts = new MemoryDraftRepository();
    const controller = new SaveController({
      documentId: 'doc-1',
      revision: 3,
      api,
      drafts,
      delayMs: 800,
    });

    await editAndPersist(controller, documentA);
    await editAndPersist(controller, documentB);

    expect(await drafts.get('doc-1')).toMatchObject({ content: documentB, baseRevision: 3 });
    await vi.advanceTimersByTimeAsync(799);
    expect(api.updates).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(api.updates).toEqual([{ documentId: 'doc-1', baseRevision: 3, content: documentB }]);
    expect(controller.state()).toMatchObject({ status: 'saved', revision: 4 });
    expect(await drafts.get('doc-1')).toBeUndefined();
  });

  it('serializes an edit made in flight and saves it against the returned revision', async () => {
    const api = new DeferredDocumentApi();
    const drafts = new MemoryDraftRepository();
    const controller = new SaveController({ documentId: 'doc-1', revision: 3, api, drafts, delayMs: 800 });
    await editAndPersist(controller, documentA);

    const flushed = controller.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.updates).toEqual([{ documentId: 'doc-1', baseRevision: 3, content: documentA }]);

    await editAndPersist(controller, documentB);
    const newerDraft = await drafts.get('doc-1');
    api.responses[0]?.resolve({ revision: 4 });
    await vi.advanceTimersByTimeAsync(0);

    expect(api.updates).toEqual([
      { documentId: 'doc-1', baseRevision: 3, content: documentA },
      { documentId: 'doc-1', baseRevision: 4, content: documentB },
    ]);
    expect(api.maxActiveRequests).toBe(1);
    expect(await drafts.get('doc-1')).toEqual({ ...newerDraft, baseRevision: 4 });

    api.responses[1]?.resolve({ revision: 5 });
    await flushed;
    expect(controller.state()).toMatchObject({ status: 'saved', revision: 5 });
    expect(await drafts.get('doc-1')).toBeUndefined();
  });

  it('keeps composing edits durable but does not save until the latest edit is resumed', async () => {
    const api = new RecordingDocumentApi({ revision: 3 });
    const drafts = new MemoryDraftRepository();
    const controller = new SaveController({ documentId: 'doc-1', revision: 3, api, drafts, delayMs: 800 });

    controller.pause();
    await editAndPersist(controller, documentA);
    await vi.advanceTimersByTimeAsync(400);
    await editAndPersist(controller, documentB);
    await vi.advanceTimersByTimeAsync(1_600);

    expect(api.updates).toHaveLength(0);
    expect(await drafts.get('doc-1')).toMatchObject({ content: documentB, baseRevision: 3 });

    controller.resume();
    await vi.advanceTimersByTimeAsync(799);
    expect(api.updates).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);

    expect(api.updates).toEqual([{ documentId: 'doc-1', baseRevision: 3, content: documentB }]);
    expect(controller.state()).toEqual({ status: 'saved', revision: 4 });
    expect(await drafts.get('doc-1')).toBeUndefined();
  });

  it('does not drain a composing edit when an older in-flight save completes', async () => {
    const api = new DeferredDocumentApi();
    const drafts = new MemoryDraftRepository();
    const controller = new SaveController({ documentId: 'doc-1', revision: 3, api, drafts, delayMs: 800 });
    await editAndPersist(controller, documentA);

    const flushed = controller.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.updates).toEqual([{ documentId: 'doc-1', baseRevision: 3, content: documentA }]);

    controller.pause();
    await editAndPersist(controller, documentB);
    api.responses[0]?.resolve({ revision: 4 });
    await flushed;
    await vi.advanceTimersByTimeAsync(1_600);

    expect(api.updates).toEqual([{ documentId: 'doc-1', baseRevision: 3, content: documentA }]);
    expect(controller.state()).toEqual({ status: 'dirty', revision: 4 });
    expect(await drafts.get('doc-1')).toMatchObject({ content: documentB, baseRevision: 4 });

    controller.resume();
    await vi.advanceTimersByTimeAsync(800);
    expect(api.updates).toEqual([
      { documentId: 'doc-1', baseRevision: 3, content: documentA },
      { documentId: 'doc-1', baseRevision: 4, content: documentB },
    ]);
    api.responses[1]?.resolve({ revision: 5 });
    await vi.advanceTimersByTimeAsync(0);

    expect(controller.state()).toEqual({ status: 'saved', revision: 5 });
    expect(await drafts.get('doc-1')).toBeUndefined();
  });

  it('continues with a durable edit that replaces the draft while its predecessor is rebasing', async () => {
    const api = new DeferredDocumentApi();
    const drafts = new PausingRebaseDraftStore();
    const controller = new SaveController({ documentId: 'doc-1', revision: 3, api, drafts, delayMs: 800 });
    await editAndPersist(controller, documentA);

    const flushed = controller.flush();
    await vi.advanceTimersByTimeAsync(0);
    await editAndPersist(controller, documentB);
    api.responses[0]?.resolve({ revision: 4 });
    await drafts.rebaseStarted.promise;

    await editAndPersist(controller, documentC);
    expect(await drafts.get('doc-1')).toMatchObject({ content: documentC, baseRevision: 4 });
    drafts.resumeRebase.resolve();
    await vi.advanceTimersByTimeAsync(0);

    expect(api.updates).toEqual([
      { documentId: 'doc-1', baseRevision: 3, content: documentA },
      { documentId: 'doc-1', baseRevision: 4, content: documentC },
    ]);
    expect(api.maxActiveRequests).toBe(1);
    api.responses[1]?.resolve({ revision: 5 });
    await flushed;

    expect(controller.state()).toEqual({ status: 'saved', revision: 5 });
    expect(await drafts.get('doc-1')).toBeUndefined();
  });

  it('retries only local cleanup after the server acknowledged the draft', async () => {
    const drafts = new MemoryDraftRepository();
    const api = new RecordingDocumentApi({ revision: 3 });
    const controller = new SaveController({ documentId: 'doc-1', revision: 3, api, drafts });
    const remove = vi.spyOn(drafts, 'delete').mockRejectedValueOnce(new Error('storage unavailable'));
    await editAndPersist(controller, documentA);
    const revision = controller.pendingDraftRevision();
    await controller.flush();
    await controller.retryDraftStorage();
    await vi.advanceTimersByTimeAsync(800);
    expect(api.updates).toHaveLength(1);
    expect(remove).toHaveBeenNthCalledWith(2, 'doc-1', revision);
    expect(await drafts.get('doc-1')).toBeUndefined();
    expect(controller.state()).toEqual({ status: 'saved', revision: 4 });
  });

  it('keeps a newer edit when a late cleanup retry completes', async () => {
    const drafts = new MemoryDraftRepository();
    const api = new RecordingDocumentApi({ revision: 3 });
    const controller = new SaveController({ documentId: 'doc-1', revision: 3, api, drafts });
    const retry = deferred<boolean>();
    vi.spyOn(drafts, 'delete')
      .mockRejectedValueOnce(new Error('storage unavailable'))
      .mockRejectedValueOnce(new Error('still unavailable'))
      .mockReturnValueOnce(retry.promise);
    await editAndPersist(controller, documentA);
    const revision = controller.pendingDraftRevision();
    await controller.flush();
    await controller.retryDraftStorage();
    expect(controller.state()).toEqual({ status: 'saved', revision: 4, cleanupDraftRevision: revision });
    expect(controller.hasUnprotectedChanges()).toBe(false);
    const cleanup = controller.retryDraftStorage();
    await editAndPersist(controller, documentB);
    retry.resolve(false);
    await cleanup;
    expect(controller.state()).toEqual({ status: 'dirty', revision: 4 });
    expect(await drafts.get('doc-1')).toMatchObject({ content: documentB, baseRevision: 4 });
    await controller.flush();
    expect(api.updates.map(update => update.content)).toEqual([documentA, documentB]);
    expect(controller.state()).toEqual({ status: 'saved', revision: 5 });
  });

  it('retries a failed in-flight draft write against the revision acknowledged meanwhile', async () => {
    const api = new DeferredDocumentApi();
    const drafts = new MemoryDraftRepository();
    const controller = new SaveController({ documentId: 'doc-1', revision: 3, api, drafts, delayMs: 800 });
    await editAndPersist(controller, documentA);
    const firstFlush = controller.flush();
    await vi.advanceTimersByTimeAsync(0);

    drafts.failPut = true;
    await editAndPersist(controller, documentB);
    api.responses[0]?.resolve({ revision: 4 });
    await firstFlush;

    expect(controller.state()).toEqual({ status: 'storage-error', revision: 4 });
    expect(controller.hasUnprotectedChanges()).toBe(true);

    drafts.failPut = false;
    await controller.retryDraftStorage();
    expect(await drafts.get('doc-1')).toMatchObject({ content: documentB, baseRevision: 4 });
    await vi.advanceTimersByTimeAsync(800);

    expect(api.updates.at(-1)).toEqual({ documentId: 'doc-1', baseRevision: 4, content: documentB });
    api.responses[1]?.resolve({ revision: 5 });
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.state()).toEqual({ status: 'saved', revision: 5 });
  });

  it('does not strand an edit made as the previous save loop settles', async () => {
    const api = new RecordingDocumentApi({ revision: 3 });
    const controller = new SaveController({
      documentId: 'doc-1',
      revision: 3,
      api,
      drafts: new MemoryDraftRepository(),
      delayMs: 800,
    });
    let settlingEdit: Promise<void> | undefined;
    controller.subscribe(() => {
      if (controller.state().status === 'saved' && controller.state().revision === 4) {
        settlingEdit ??= controller.edit(documentB);
      }
    });
    await editAndPersist(controller, documentA);

    await vi.advanceTimersByTimeAsync(800);
    await settlingEdit;
    await vi.advanceTimersByTimeAsync(800);

    expect(api.updates).toEqual([
      { documentId: 'doc-1', baseRevision: 3, content: documentA },
      { documentId: 'doc-1', baseRevision: 4, content: documentB },
    ]);
    expect(controller.state()).toEqual({ status: 'saved', revision: 5 });
  });

  it('keeps the draft and enters conflict without overwriting', async () => {
    const drafts = new MemoryDraftRepository();
    const controller = new SaveController({
      documentId: 'doc-1',
      revision: 3,
      api: new ConflictDocumentApi(),
      drafts,
      delayMs: 800,
    });
    await editAndPersist(controller, documentA);

    await controller.flush();

    expect(controller.state().status).toBe('conflict');
    expect(await drafts.get('doc-1')).toMatchObject({ content: documentA, baseRevision: 3 });
  });

  it('keeps the draft and reports offline after a network error', async () => {
    const drafts = new MemoryDraftRepository();
    const controller = new SaveController({
      documentId: 'doc-1',
      revision: 3,
      api: new OfflineDocumentApi(),
      drafts,
      delayMs: 800,
    });
    await editAndPersist(controller, documentA);

    await controller.flush();

    expect(controller.state().status).toBe('offline');
    expect(await drafts.get('doc-1')).toMatchObject({ content: documentA, baseRevision: 3 });
  });

  it('keeps an edit in memory after draft storage fails and retries before saving', async () => {
    const api = new RecordingDocumentApi({ revision: 3 });
    const drafts = new MemoryDraftRepository();
    drafts.failPut = true;
    const controller = new SaveController({
      documentId: 'doc-1',
      revision: 3,
      api,
      drafts,
      delayMs: 800,
    });

    await editAndPersist(controller, documentA);
    await vi.advanceTimersByTimeAsync(800);

    expect(controller.state().status).toBe('storage-error');
    expect(controller.hasUnprotectedChanges()).toBe(true);
    expect(api.updates).toHaveLength(0);

    drafts.failPut = false;
    await controller.retryDraftStorage();
    expect(controller.hasUnprotectedChanges()).toBe(false);
    await vi.advanceTimersByTimeAsync(800);

    expect(api.updates).toEqual([{ documentId: 'doc-1', baseRevision: 3, content: documentA }]);
    expect(controller.state()).toEqual({ status: 'saved', revision: 4 });
  });

  it('clears an idle save when disposed without a flush', async () => {
    const api = new RecordingDocumentApi({ revision: 3 });
    const controller = new SaveController({
      documentId: 'doc-1',
      revision: 3,
      api,
      drafts: new MemoryDraftRepository(),
      delayMs: 800,
    });
    await editAndPersist(controller, documentA);

    await controller.dispose();
    await vi.advanceTimersByTimeAsync(800);

    expect(api.updates).toHaveLength(0);
  });

  it('can flush the persisted draft while disposing', async () => {
    const api = new RecordingDocumentApi({ revision: 3 });
    const controller = new SaveController({
      documentId: 'doc-1',
      revision: 3,
      api,
      drafts: new MemoryDraftRepository(),
      delayMs: 800,
    });
    await editAndPersist(controller, documentA);

    await controller.dispose({ flush: true });

    expect(api.updates).toEqual([{ documentId: 'doc-1', baseRevision: 3, content: documentA }]);
  });

  it('resolves a handled conflict against an explicitly loaded server revision', async () => {
    const drafts = new MemoryDraftRepository();
    const controller = new SaveController({
      documentId: 'doc-1',
      revision: 3,
      api: new ConflictDocumentApi(),
      drafts,
      delayMs: 800,
    });
    await editAndPersist(controller, documentA);
    await controller.flush();

    await controller.resolveConflict(7);

    expect(controller.state()).toEqual({ status: 'saved', revision: 7 });
    expect(await drafts.get('doc-1')).toBeUndefined();
  });
});

it('adopts external revisions only while idle and protects queued local drafts', async () => {
  const drafts = new MemoryDraftRepository();
  const api = new RecordingDocumentApi({ revision: 1 });
  const controller = new SaveController({ documentId: 'doc-1', revision: 1, drafts, api });
  expect(controller.receiveExternalRevision(2)).toBe('accepted');
  await editAndPersist(controller, documentB);
  expect(controller.receiveExternalRevision(3)).toBe('conflict');
  await controller.flush();
  expect(api.updates).toHaveLength(0);
  expect((await drafts.get('doc-1'))?.content).toEqual(documentB);
  expect(controller.state()).toEqual({ status: 'conflict', revision: 2 });
});

it('defers external revisions during a save and preserves a newer draft', async () => {
  const drafts = new MemoryDraftRepository();
  const api = new DeferredDocumentApi();
  const controller = new SaveController({ documentId: 'doc-1', revision: 1, drafts, api });
  await editAndPersist(controller, documentA);
  const saving = controller.flush();
  await vi.advanceTimersByTimeAsync(0);
  expect(controller.receiveExternalRevision(3)).toBe('deferred');
  await editAndPersist(controller, documentB);
  api.responses[0]!.resolve({ revision: 2 });
  await vi.advanceTimersByTimeAsync(0);
  api.responses[1]!.resolve({ revision: 3 });
  await saving;
  expect(controller.receiveExternalRevision(3)).toBe('unchanged');
  expect(controller.state()).toEqual({ status: 'saved', revision: 3 });
});

it.each(['false', 'throw'])(
  'invalidates protection after autosave rebase %s and retries persistence',
  async failure => {
    const drafts = new MemoryDraftRepository();
    const api = new DeferredDocumentApi();
    const controller = new SaveController({ documentId: 'doc-1', revision: 1, api, drafts });
    await editAndPersist(controller, documentA);
    const saving = controller.flush();
    await vi.advanceTimersByTimeAsync(0);
    await editAndPersist(controller, documentB);
    vi.spyOn(drafts, 'rebase').mockImplementationOnce(async () => {
      if (failure === 'throw') throw new Error('disk unavailable');
      return false;
    });
    api.responses[0]!.resolve({ revision: 2 });
    await saving;
    expect(controller.state().status).toBe('storage-error');
    expect(controller.hasUnprotectedChanges()).toBe(true);
    await controller.retryDraftStorage();
    expect(controller.hasUnprotectedChanges()).toBe(false);
    expect((await drafts.get('doc-1'))?.baseRevision).toBe(2);
    await controller.dispose();
  },
);

it('does not resolve a newer edit with the receipt for an older conflict source', async () => {
  const drafts = new MemoryDraftRepository();
  const controller = new SaveController({ documentId: 'doc-1', revision: 1, api: new ConflictDocumentApi(), drafts });
  await editAndPersist(controller, documentA);
  await controller.flush();
  const sourceRevision = controller.pendingDraftRevision()!;
  const deleting = deferred<void>();
  const released = deferred<void>();
  const originalDelete = drafts.delete.bind(drafts);
  vi.spyOn(drafts, 'delete').mockImplementationOnce(async (...args) => {
    deleting.resolve();
    await released.promise;
    return originalDelete(...args);
  });
  const resolving = controller.resolveConflict(2, sourceRevision);
  await deleting.promise;
  await editAndPersist(controller, documentB);
  released.resolve();
  await resolving;
  expect(controller.state().status).toBe('conflict');
  expect(controller.pendingDraftRevision()).not.toBe(sourceRevision);
  expect((await drafts.get('doc-1'))?.content).toEqual(documentB);
  await controller.resolveConflict(2, sourceRevision);
  expect((await drafts.get('doc-1'))?.content).toEqual(documentB);
  await controller.dispose();
});
