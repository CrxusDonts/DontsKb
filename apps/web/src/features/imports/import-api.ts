import { BackendApiError, type BackendComponents, backendData, type createBackendClient } from '@dontskb/api-client';

type Schemas = BackendComponents['schemas'];
export type ImportWarning = { path: string; message: string };
export type ImportPreviewDocument = { path: string; title: string; parentPath: string | null; tags: string[] };
export type ImportPreview = { documents: ImportPreviewDocument[]; assetCount: number; warnings: ImportWarning[] };
export type ImportedDocument = Schemas['ExchangeImportedDocument'];
export type ImportResult = { documents: ImportedDocument[]; warnings: ImportWarning[] };
export type PendingImport = { operationId: string; digest: string };
export type PendingStore = { load(): PendingImport | null; save(value: PendingImport | null): void };
export interface WorkspaceImportApi {
  preview(files: readonly File[], signal?: AbortSignal): Promise<ImportPreview>;
  importWorkspace(files: readonly File[]): Promise<ImportResult>;
  recover?(): Promise<ImportResult | null>;
  pendingOperation?(): string | null;
}
export class ImportOutcomeUnknownError extends Error {
  constructor() {
    super('尚未确认导入结果。请核对导入状态，原操作不会自动重复提交。');
    this.name = 'ImportOutcomeUnknownError';
  }
}
const warnings = (values: Schemas['ExchangeWarning'][]): ImportWarning[] =>
  values.map(value => ({ path: value.path, message: value.desc }));
const receipt = (value: Schemas['ExchangeImportOperation']): ImportResult => ({
  documents: value.documents,
  warnings: warnings(value.warnings),
});
function multipart(files: readonly File[], pending?: PendingImport): FormData {
  const form = new FormData();
  for (const file of files) form.append('files', file, file.name);
  if (pending) {
    form.set('digest', pending.digest);
    form.set('operationId', pending.operationId);
  }
  return form;
}
export function createWorkspaceImportApi(
  client: ReturnType<typeof createBackendClient>,
  options: { pendingStore: PendingStore },
): WorkspaceImportApi {
  const storage = options.pendingStore;
  let reviewed: { files: readonly File[]; digest: string } | null = null;
  const recover = async (): Promise<ImportResult | null> => {
    const pending = storage.load();
    if (!pending) return null;
    let operation: Schemas['ExchangeImportOperation'];
    try {
      operation = backendData(
        await client.GET('/api/v1/exchange/imports/{operationId}', {
          params: { path: { operationId: pending.operationId } },
        }),
      );
    } catch {
      throw new ImportOutcomeUnknownError();
    }
    if (operation.state === 'completed') {
      storage.save(null);
      return receipt(operation);
    }
    if (operation.state === 'failed') {
      storage.save(null);
      reviewed = null;
      throw new Error(
        `本次导入未完成，没有创建页面。已上传的 ${operation.uploadedAssetIds.length} 个私有附件保留；请核对后重新选择文件预览。`,
      );
    }
    throw new ImportOutcomeUnknownError();
  };
  return {
    pendingOperation: () => storage.load()?.operationId ?? null,
    recover,
    async preview(files, signal) {
      if (storage.load()) throw new ImportOutcomeUnknownError();
      const result = await client.POST('/api/v1/exchange/imports/preview', {
        body: { files: [] },
        bodySerializer: () => multipart(files),
        ...(signal === undefined ? {} : { signal }),
      });
      signal?.throwIfAborted();
      const value = backendData(result);
      reviewed = { files: [...files], digest: value.digest };
      const byId = new Map(value.documents.map(document => [document.id, document.path]));
      return {
        documents: value.documents.map(document => ({
          path: document.path,
          title: document.title,
          parentPath: document.parentId ? (byId.get(document.parentId) ?? null) : null,
          tags: document.tags,
        })),
        assetCount: value.assetCount,
        warnings: warnings(value.warnings),
      };
    },
    async importWorkspace(files) {
      if (storage.load()) {
        const result = await recover();
        if (result) return result;
      }
      if (
        !reviewed ||
        reviewed.files.length !== files.length ||
        reviewed.files.some((file, index) => file !== files[index])
      )
        throw new Error('文件已变化，请先重新预览。');
      const pending = { operationId: crypto.randomUUID(), digest: reviewed.digest };
      storage.save(pending);
      let result;
      try {
        result = await client.POST('/api/v1/exchange/imports/confirm', {
          body: { files: [], ...pending },
          bodySerializer: () => multipart(files, pending),
        });
      } catch {
        const recovered = await recover();
        if (recovered) return recovered;
        throw new ImportOutcomeUnknownError();
      }
      if (!result.response.ok) {
        if (result.response.status >= 500 || [408, 409, 429].includes(result.response.status)) {
          const recovered = await recover();
          if (recovered) return recovered;
          throw new ImportOutcomeUnknownError();
        }
        storage.save(null);
        try {
          backendData(result);
        } catch (error) {
          throw error instanceof BackendApiError ? new Error(error.desc) : error;
        }
      }
      const operation = backendData(result);
      if (operation.state !== 'completed') throw new ImportOutcomeUnknownError();
      storage.save(null);
      reviewed = null;
      return receipt(operation);
    },
  };
}
