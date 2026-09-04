import type { EditorDocument } from '@dontskb/editor';

import type { DocumentDraft, DraftStore } from './draft-store';

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'offline' | 'conflict';

export interface SaveState {
  status: SaveStatus;
  revision: number;
}

export interface DocumentUpdate {
  documentId: string;
  baseRevision: number;
  content: EditorDocument;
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
  draftRevision: string;
  persisted: Promise<boolean>;
}

interface SaveControllerOptions {
  documentId: string;
  revision: number;
  api: DocumentSaveApi;
  drafts: Pick<DraftStore, 'delete' | 'put'>;
  delayMs?: number;
  onSaved?: ((result: DocumentUpdateResult & { content: EditorDocument }) => void) | undefined;
}

type SaveListener = () => void;

export class SaveController {
  private readonly documentId: string;
  private readonly api: DocumentSaveApi;
  private readonly drafts: Pick<DraftStore, 'delete' | 'put'>;
  private readonly delayMs: number;
  private readonly onSaved: SaveControllerOptions['onSaved'];
  private readonly listeners = new Set<SaveListener>();
  private currentState: SaveState;
  private pendingEdit: PendingEdit | undefined;
  private writeTail = Promise.resolve();
  private saveLoop: Promise<void> | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor({ documentId, revision, api, drafts, delayMs = 800, onSaved }: SaveControllerOptions) {
    this.documentId = documentId;
    this.api = api;
    this.drafts = drafts;
    this.delayMs = delayMs;
    this.onSaved = onSaved;
    this.currentState = { status: 'saved', revision };
  }

  state(): SaveState {
    return this.currentState;
  }

  subscribe(listener: SaveListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async edit(content: EditorDocument): Promise<void> {
    this.clearTimer();
    const draftRevision = crypto.randomUUID();
    const draft: DocumentDraft = {
      documentId: this.documentId,
      baseRevision: this.currentState.revision,
      draftRevision,
      content,
      updatedAt: Date.now(),
    };
    const write = this.writeTail.then(() => this.drafts.put(draft));
    this.writeTail = write.then(() => undefined, () => undefined);
    const persisted = write.then(
      () => true,
      () => {
        if (this.pendingEdit?.draftRevision === draftRevision) {
          this.updateState('offline');
        }
        return false;
      },
    );

    this.pendingEdit = { content, draftRevision, persisted };
    if (this.currentState.status !== 'conflict') {
      this.updateState('dirty');
    }

    const wasPersisted = await persisted;
    if (
      wasPersisted
      && this.pendingEdit?.draftRevision === draftRevision
      && this.saveLoop === undefined
      && this.currentState.status !== 'conflict'
    ) {
      this.scheduleSave();
    }
  }

  async flush(): Promise<void> {
    this.clearTimer();
    if (this.currentState.status === 'conflict') {
      return;
    }
    if (this.saveLoop !== undefined) {
      await this.saveLoop;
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
      }
    }
  }

  async resolveConflict(revision: number): Promise<void> {
    this.clearTimer();
    await this.writeTail;
    const draftRevision = this.pendingEdit?.draftRevision;
    if (draftRevision !== undefined) {
      await this.drafts.delete(this.documentId, draftRevision);
    }
    this.pendingEdit = undefined;
    this.currentState = { status: 'saved', revision };
    this.emit();
  }

  async dispose({ flush = false }: { flush?: boolean } = {}): Promise<void> {
    this.clearTimer();
    if (flush) {
      await this.flush();
    }
    this.listeners.clear();
  }

  private async drainPendingEdits(): Promise<void> {
    while (this.pendingEdit !== undefined) {
      const edit = this.pendingEdit;
      if (!await edit.persisted) {
        return;
      }
      if (this.pendingEdit !== edit) {
        continue;
      }

      this.updateState('saving');
      try {
        const saved = await this.api.updateDocument({
          documentId: this.documentId,
          baseRevision: this.currentState.revision,
          content: edit.content,
        });
        this.currentState = { status: 'saving', revision: saved.revision };
        await this.drafts.delete(this.documentId, edit.draftRevision);
        this.onSaved?.({ revision: saved.revision, content: edit.content });
      } catch (error) {
        this.updateState(error instanceof DocumentConflictError ? 'conflict' : 'offline');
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
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, this.delayMs);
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

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
