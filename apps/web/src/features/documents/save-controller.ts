import { CURRENT_CONTENT_SCHEMA_VERSION, type EditorDocument } from '@dontskb/editor';

import type { DocumentDraft, DraftRepository } from './draft-store';

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'offline' | 'conflict' | 'storage-error';

export interface SaveState {
  status: SaveStatus;
  revision: number;
}

export interface DocumentUpdate {
  documentId: string;
  baseRevision: number;
  content: EditorDocument;
  title?: string;
}

export interface DocumentUpdateResult {
  revision: number;
}

export interface DocumentSaveApi {
  updateDocument(update: DocumentUpdate): Promise<DocumentUpdateResult>;
}

export class DocumentConflictError extends Error {
  constructor() {
    super('The document revision conflicts with the server.');
    this.name = 'DocumentConflictError';
  }
}

interface PendingEdit {
  content: EditorDocument;
  title?: string;
  baseRevision: number;
  draftRevision: string;
  persisted: Promise<boolean>;
  draftProtected: boolean;
}

interface SaveControllerOptions {
  documentId: string;
  revision: number;
  api: DocumentSaveApi;
  drafts: Pick<DraftRepository, 'delete' | 'put' | 'rebase'>;
  delayMs?: number;
  onSaved?: ((result: DocumentUpdateResult & { content: EditorDocument; title?: string }) => void) | undefined;
}

type SaveListener = () => void;

export class SaveController {
  private readonly sessionId = crypto.randomUUID();
  private readonly documentId: string;
  private readonly api: DocumentSaveApi;
  private readonly drafts: Pick<DraftRepository, 'delete' | 'put' | 'rebase'>;
  private readonly delayMs: number;
  private readonly onSaved: SaveControllerOptions['onSaved'];
  private readonly listeners = new Set<SaveListener>();
  private currentState: SaveState;
  private pendingEdit: PendingEdit | undefined;
  private writeTail = Promise.resolve();
  private saveLoop: Promise<void> | undefined;
  private revisionMutation: Promise<void> | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private paused = false;

  constructor({ documentId, revision, api, drafts, delayMs = 800, onSaved }: SaveControllerOptions) {
    this.documentId = documentId;
    this.api = api;
    this.drafts = drafts;
    this.delayMs = delayMs;
    this.onSaved = onSaved;
    this.currentState = { status: 'saved', revision };
  }

  pendingDraftRevision(): string | undefined {
    return this.pendingEdit?.draftRevision;
  }

  state(): SaveState {
    return this.currentState;
  }

  receiveExternalRevision(revision: number, protectEditor = false): 'unchanged' | 'deferred' | 'accepted' | 'conflict' {
    if (revision <= this.currentState.revision) return 'unchanged';
    // A read may see our own write before its response arrives. Wait for that
    // acknowledgement before deciding whether this revision is external.
    if (this.saveLoop !== undefined || this.revisionMutation !== undefined) return 'deferred';
    if (protectEditor || this.paused || this.pendingEdit !== undefined || this.currentState.status !== 'saved') {
      this.clearTimer();
      if (this.currentState.status !== 'conflict') this.updateState('conflict');
      return 'conflict';
    }
    this.currentState = { status: 'saved', revision };
    this.emit();
    return 'accepted';
  }

  hasUnprotectedChanges(): boolean {
    return this.pendingEdit !== undefined && !this.pendingEdit.draftProtected;
  }

  subscribe(listener: SaveListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  pause(): void {
    this.paused = true;
    this.clearTimer();
  }

  resume(): void {
    if (!this.paused) {
      return;
    }
    this.paused = false;
    if (
      this.pendingEdit?.draftProtected === true &&
      this.saveLoop === undefined &&
      this.currentState.status !== 'conflict'
    ) {
      this.scheduleSave();
    }
  }

  async edit(content: EditorDocument, title?: string): Promise<void> {
    this.clearTimer();
    const edit: PendingEdit = {
      baseRevision: this.currentState.revision,
      content,
      ...(title === undefined ? {} : { title }),
      draftRevision: crypto.randomUUID(),
      draftProtected: false,
      persisted: Promise.resolve(false),
    };
    this.pendingEdit = edit;
    if (this.currentState.status !== 'conflict') {
      this.updateState('dirty');
    }
    edit.persisted = this.persistDraft(edit);

    const wasPersisted = await edit.persisted;
    if (
      wasPersisted &&
      this.pendingEdit === edit &&
      this.saveLoop === undefined &&
      !this.paused &&
      this.currentState.status !== 'conflict'
    ) {
      this.scheduleSave();
    }
  }

  async retryDraftStorage(): Promise<void> {
    const edit = this.pendingEdit;
    if (edit === undefined || edit.draftProtected || this.currentState.status === 'conflict') {
      return;
    }

    edit.persisted = this.persistDraft(edit);
    if (!(await edit.persisted) || this.pendingEdit !== edit) {
      return;
    }
    this.updateState('dirty');
    if (this.saveLoop === undefined && !this.paused) {
      this.scheduleSave();
    }
  }

  async flush(): Promise<void> {
    while (this.revisionMutation !== undefined) {
      await this.revisionMutation;
    }
    await this.flushPendingEdits();
  }

  // Moves share the document revision with content saves. Reserve this boundary
  // before flushing so edits/navigation during the request cannot save an old revision.
  mutateRevision<T extends DocumentUpdateResult>(mutate: (revision: number) => Promise<T>): Promise<T> {
    return this.coordinateRevision(async revision => {
      const result = await mutate(revision);
      this.currentState = { ...this.currentState, revision: result.revision };
      await this.rebasePendingDraft(result.revision);
      this.emit();
      return result;
    });
  }

  // Metadata-only mutations share the same ordering boundary without treating
  // historical snapshot metadata as a live document acknowledgement.
  coordinateRevision<T>(mutate: (revision: number) => Promise<T>): Promise<T> {
    this.clearTimer();
    const previous = this.revisionMutation;
    const mutation = Promise.resolve().then(async () => {
      await previous;
      await this.flushPendingEdits();
      if (this.pendingEdit !== undefined || this.currentState.status !== 'saved') {
        throw new Error('Save the current document before moving it.');
      }
      return mutate(this.currentState.revision);
    });
    const settled = mutation.then(
      () => undefined,
      () => undefined,
    );
    this.revisionMutation = settled;
    return mutation.finally(() => {
      if (this.revisionMutation === settled) {
        this.revisionMutation = undefined;
        this.refreshState();
        if (this.pendingEdit?.draftProtected === true && this.currentState.status !== 'conflict') {
          this.scheduleSave();
        }
      }
    });
  }

  private async rebasePendingDraft(revision: number): Promise<void> {
    while (this.pendingEdit !== undefined) {
      const edit = this.pendingEdit;
      edit.baseRevision = revision;
      if (!(await edit.persisted)) {
        if (this.pendingEdit !== edit) continue;
        this.updateState('storage-error');
        return;
      }
      try {
        const rebased = await this.drafts.rebase(this.documentId, edit.draftRevision, revision);
        if (this.pendingEdit !== edit) continue;
        if (!rebased) {
          edit.draftProtected = false;
          edit.persisted = Promise.resolve(false);
          this.updateState('storage-error');
        }
      } catch {
        if (this.pendingEdit !== edit) continue;
        edit.draftProtected = false;
        edit.persisted = Promise.resolve(false);
        this.updateState('storage-error');
      }
      return;
    }
  }

  private async flushPendingEdits(): Promise<void> {
    this.clearTimer();
    if (this.currentState.status === 'conflict') {
      return;
    }
    if (this.saveLoop !== undefined) {
      await this.saveLoop;
      return;
    }
    if (this.paused) {
      return;
    }
    if (this.pendingEdit === undefined) {
      return;
    }

    const loop = this.drainPendingEdits();
    this.saveLoop = loop;
    try {
      await loop;
    } finally {
      if (this.saveLoop === loop) {
        this.saveLoop = undefined;
        this.refreshState();
      }
    }
  }

  async resolveConflict(revision: number, expectedDraftRevision?: string): Promise<void> {
    this.clearTimer();
    await this.writeTail;
    const draftRevision = this.pendingEdit?.draftRevision;
    if (expectedDraftRevision !== undefined && draftRevision !== expectedDraftRevision) return;
    if (draftRevision !== undefined) {
      await this.drafts.delete(this.documentId, draftRevision);
    }
    if (expectedDraftRevision !== undefined && this.pendingEdit?.draftRevision !== expectedDraftRevision) return;
    this.pendingEdit = undefined;
    this.currentState = { status: 'saved', revision };
    this.emit();
  }

  async dispose({ flush = false }: { flush?: boolean } = {}): Promise<void> {
    this.clearTimer();
    // Clear only subscriptions present at disposal, before an async flush can
    // outlive a remount and remove the replacement subscriptions.
    this.listeners.clear();
    if (flush) {
      await this.flush();
    }
  }

  private async drainPendingEdits(): Promise<void> {
    while (this.pendingEdit !== undefined) {
      if (this.paused) {
        return;
      }
      const edit = this.pendingEdit;
      if (!(await edit.persisted)) {
        if (this.pendingEdit !== edit) continue;
        return;
      }
      if (this.pendingEdit !== edit) {
        continue;
      }
      if (this.paused) {
        return;
      }

      this.updateState('saving');
      let saved: DocumentUpdateResult;
      try {
        saved = await this.api.updateDocument({
          documentId: this.documentId,
          baseRevision: this.currentState.revision,
          content: edit.content,
          ...(edit.title === undefined ? {} : { title: edit.title }),
        });
      } catch (error) {
        this.updateState(error instanceof DocumentConflictError ? 'conflict' : 'offline');
        return;
      }

      this.currentState = { status: 'saving', revision: saved.revision };
      this.onSaved?.({
        revision: saved.revision,
        content: edit.content,
        ...(edit.title === undefined ? {} : { title: edit.title }),
      });
      try {
        await this.drafts.delete(this.documentId, edit.draftRevision);
        if (this.pendingEdit !== edit) {
          await this.rebasePendingDraft(saved.revision);
          if (this.pendingEdit?.draftProtected !== true) return;
        }
      } catch {
        if (this.pendingEdit !== undefined) {
          this.pendingEdit.baseRevision = saved.revision;
          this.pendingEdit.draftProtected = false;
          this.pendingEdit.persisted = Promise.resolve(false);
        }
        this.updateState('storage-error');
        return;
      }

      if (this.pendingEdit === edit) {
        this.pendingEdit = undefined;
        this.updateState('saved');
      } else {
        this.updateState('dirty');
      }
    }
  }

  private scheduleSave(): void {
    this.clearTimer();
    if (this.paused || this.revisionMutation !== undefined) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, this.delayMs);
  }

  private persistDraft(edit: PendingEdit): Promise<boolean> {
    const write = this.writeTail.then(async () => {
      // Never interrupt a write already in progress. Only skip queued snapshots
      // superseded by a newer edit, whose own persistence still protects leaving.
      if (this.pendingEdit !== edit) return false;
      const draft: DocumentDraft = {
        documentId: this.documentId,
        sessionId: this.sessionId,
        baseRevision: edit.baseRevision,
        draftRevision: edit.draftRevision,
        content: edit.content,
        contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
        ...(edit.title === undefined ? {} : { title: edit.title }),
        updatedAt: Date.now(),
      };
      await this.drafts.put(draft);
      return true;
    });
    this.writeTail = write.then(
      () => undefined,
      () => undefined,
    );
    return write.then(
      persisted => {
        if (!persisted) return false;
        edit.draftProtected = true;
        if (this.pendingEdit === edit) {
          this.refreshState();
        }
        return true;
      },
      () => {
        if (this.pendingEdit === edit && this.currentState.status !== 'conflict') {
          this.updateState('storage-error');
        }
        return false;
      },
    );
  }

  private clearTimer(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private updateState(status: SaveStatus): void {
    this.currentState = { ...this.currentState, status };
    this.emit();
  }

  private refreshState(): void {
    this.currentState = { ...this.currentState };
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
