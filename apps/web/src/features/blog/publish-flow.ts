export interface PendingPublication {
  previewId: string;
  operationId: string;
}
export interface PublicationStorage {
  load(): PendingPublication | null;
  save(value: PendingPublication | null): void;
}
export class PublishFlow<P extends { id: string }, R> {
  preview: P | null = null;
  pending: PendingPublication | null = null;
  private generation = 0;
  private inFlight: Promise<R> | null = null;
  constructor(
    private readonly preparePreview: (revision: number) => Promise<P>,
    private readonly publish: (request: { previewId: string; operationId: string }) => Promise<R>,
    private readonly storage?: PublicationStorage,
  ) {
    this.pending = storage?.load() ?? null;
  }
  invalidate() {
    if (this.pending) throw new Error('请先重试并确认上次发布结果。');
    this.generation++;
    this.preview = null;
  }
  async prepare(save: () => Promise<number>): Promise<P> {
    this.invalidate();
    const generation = this.generation;
    const revision = await save();
    if (generation !== this.generation) throw new Error('文章已变化，请重新预览。');
    const preview = await this.preparePreview(revision);
    if (generation !== this.generation) throw new Error('文章已变化，请重新预览。');
    this.preview = preview;
    return preview;
  }
  confirm(): Promise<R> {
    if (this.inFlight) return this.inFlight;
    if (!this.preview && !this.pending) return Promise.reject(new Error('请先生成预览。'));
    if (!this.pending) {
      const pending = { previewId: this.preview!.id, operationId: crypto.randomUUID() };
      try {
        this.storage?.save(pending);
      } catch {
        throw new Error('浏览器无法保存发布请求，请启用会话存储后重试。');
      }
      this.pending = pending;
    }
    this.inFlight = this.publish(this.pending)
      .then(receipt => {
        this.storage?.save(null);
        this.pending = null;
        this.preview = null;
        return receipt;
      })
      .finally(() => {
        this.inFlight = null;
      });
    return this.inFlight;
  }
  rejected() {
    this.storage?.save(null);
    this.pending = null;
    this.preview = null;
    this.generation++;
  }
}
