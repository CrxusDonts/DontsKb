import type { CreateDocumentInput, DocumentApi, DocumentSnapshot } from '../use-document';
import { platformStorageName } from '../../../platform/storage-scope';

type Intent = { input: CreateDocumentInput; receipt?: DocumentSnapshot };

/** One user intent survives remounts. Follow-up work never repeats a confirmed create. */
export class PageCreation {
  private intent: Intent | undefined;
  private key: string;
  private scope: string | undefined;
  private loaded = false;
  constructor(
    private readonly intentKey: string,
    private readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = sessionStorage,
  ) {
    this.key = platformStorageName(`page-creation:${intentKey}`);
  }

  get confirmed(): boolean {
    return this.intent?.receipt !== undefined;
  }

  async create(
    api: Pick<DocumentApi, 'createDocument' | 'creationScope'>,
    input: CreateDocumentInput,
  ): Promise<DocumentSnapshot> {
    const scope = (await api.creationScope?.()) ?? { accountId: 'provided-api', isCurrent: () => true };
    if (!scope.isCurrent()) throw new Error('账号会话已改变，请重试。');
    if (this.scope !== scope.accountId) {
      this.scope = scope.accountId;
      this.key = platformStorageName(`page-creation:${scope.accountId}:${this.intentKey}`);
      this.intent = undefined;
      this.loaded = false;
    }
    if (!this.loaded) {
      const saved = this.storage.getItem(this.key);
      if (saved !== null) {
        const parsed = JSON.parse(saved) as Intent;
        if (
          typeof parsed.input?.operationId !== 'string' ||
          typeof parsed.input.title !== 'string' ||
          !parsed.input.content
        ) {
          throw new Error('本机创建记录不可读取，请保留记录并重试。');
        }
        this.intent = parsed;
      }
      this.loaded = true;
    }
    if (this.intent === undefined) {
      this.intent = { input: structuredClone({ ...input, operationId: crypto.randomUUID() }) };
    }
    // Persist before sending, including when an earlier persistence attempt failed.
    this.storage.setItem(this.key, JSON.stringify(this.intent));
    if (this.intent.receipt === undefined) {
      const receipt = await api.createDocument(this.intent.input);
      if (!scope.isCurrent()) throw new Error('账号会话已改变，创建结果将在原账号重试时核实。');
      this.intent.receipt = receipt;
      this.storage.setItem(this.key, JSON.stringify(this.intent));
    }
    return this.intent.receipt;
  }

  finish(): void {
    this.storage.removeItem(this.key);
    this.intent = undefined;
  }
}
