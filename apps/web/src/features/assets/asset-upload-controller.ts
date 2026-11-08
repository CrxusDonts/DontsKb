import type { AssetApi, AssetMetadata } from './asset-api';

export type AssetUploadKind = 'image' | 'attachment';
export type AssetUploadStatus = 'uploading' | 'failed';

export interface AssetUploadSnapshot {
  id: string;
  kind: AssetUploadKind;
  file: File;
  status: AssetUploadStatus;
  previewUrl?: string | undefined;
  error?: string | undefined;
  attempt: number;
  assetId?: string | undefined;
}

interface ObjectUrlStore {
  createObjectURL(file: Blob): string;
  revokeObjectURL(url: string): void;
}

interface AssetUploadEntry extends AssetUploadSnapshot {
  abortController: AbortController;
  onUploaded: (id: string, asset: AssetMetadata) => void;
}

export class AssetUploadController {
  private readonly uploads = new Map<string, AssetUploadEntry>();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly api: AssetApi,
    private readonly urls: ObjectUrlStore = URL,
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  start(file: File, kind: AssetUploadKind, onUploaded: (id: string, asset: AssetMetadata) => void): string {
    const id = crypto.randomUUID();
    let previewUrl: string | undefined;
    if (kind === 'image') {
      try {
        previewUrl = this.urls.createObjectURL(file);
      } catch {
        // Non-browser test/SSR runtimes can expose an incompatible object URL implementation.
      }
    }
    const entry: AssetUploadEntry = {
      id,
      kind,
      file,
      status: 'uploading',
      previewUrl,
      attempt: 1,
      abortController: new AbortController(),
      onUploaded,
    };
    this.uploads.set(id, entry);
    this.emit();
    this.run(entry);
    return id;
  }

  get(id: string): AssetUploadSnapshot | undefined {
    const entry = this.uploads.get(id);
    return entry === undefined ? undefined : this.snapshot(entry);
  }

  all(): readonly AssetUploadSnapshot[] {
    return [...this.uploads.values()].map(entry => this.snapshot(entry));
  }

  hasUnfinishedUploads(): boolean {
    return this.uploads.size > 0;
  }

  retry(id: string): boolean {
    const entry = this.uploads.get(id);
    if (entry === undefined || entry.status !== 'failed') {
      return false;
    }
    entry.status = 'uploading';
    entry.error = undefined;
    entry.attempt += 1;
    entry.abortController = new AbortController();
    this.emit();
    this.run(entry);
    return true;
  }

  remove(id: string): boolean {
    const entry = this.uploads.get(id);
    if (entry === undefined) {
      return false;
    }
    entry.abortController.abort();
    this.uploads.delete(id);
    if (entry.previewUrl !== undefined) {
      this.urls.revokeObjectURL(entry.previewUrl);
    }
    this.emit();
    return true;
  }

  dispose(): void {
    for (const id of [...this.uploads.keys()]) {
      this.remove(id);
    }
    this.listeners.clear();
  }

  private snapshot(entry: AssetUploadEntry): AssetUploadSnapshot {
    return {
      id: entry.id,
      kind: entry.kind,
      file: entry.file,
      status: entry.status,
      previewUrl: entry.previewUrl,
      error: entry.error,
      attempt: entry.attempt,
      assetId: entry.assetId,
    };
  }

  private run(entry: AssetUploadEntry): void {
    const attempt = entry.attempt;
    const signal = entry.abortController.signal;
    void this.api
      .upload(entry.file, signal, {
        ...(entry.assetId ? { resumeAssetId: entry.assetId } : {}),
        onUploadStarted: async assetId => {
          // Keep this attempt's stable server ID even if cancellation arrives with
          // the prepare response. A retry of this entry must reuse its ticket.
          entry.assetId = assetId;
        },
      })
      .then(
        asset => {
          const current = this.uploads.get(entry.id);
          if (current !== entry || current.attempt !== attempt || signal.aborted) {
            return;
          }
          try {
            current.onUploaded(current.id, asset);
          } finally {
            this.remove(current.id);
          }
        },
        (error: unknown) => {
          const current = this.uploads.get(entry.id);
          if (current !== entry || current.attempt !== attempt || signal.aborted) {
            return;
          }
          current.status = 'failed';
          current.error = error instanceof Error ? error.message : '文件上传失败，请重试。';
          this.emit();
        },
      );
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
