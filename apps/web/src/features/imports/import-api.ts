import { createApiClient, type components } from '@dontskb/api-client';

type ApiClient = ReturnType<typeof createApiClient>;

export type ImportWarning = components['schemas']['ImportWarningDto'];
export type ImportPreviewDocument = components['schemas']['ImportPreviewDocumentDto'];
export type ImportPreview = components['schemas']['ImportPreviewDto'];
export type ImportedDocument = components['schemas']['ImportedDocumentDto'];
export type ImportResult = components['schemas']['ImportCommitDto'];

export interface WorkspaceImportApi {
  preview(files: readonly File[], signal?: AbortSignal): Promise<ImportPreview>;
  importWorkspace(files: readonly File[]): Promise<ImportResult>;
}

export class ImportOutcomeUnknownError extends Error {
  constructor() {
    super('未能确认导入结果。请先在工作区中核实是否已创建页面，再决定是否重新导入。');
    this.name = 'ImportOutcomeUnknownError';
  }
}

function problem(error: unknown, fallback: string): Error {
  if (typeof error === 'object' && error !== null && 'detail' in error && typeof error.detail === 'string') {
    return new Error(error.detail);
  }
  return new Error(fallback);
}

function multipart(files: readonly File[]): FormData {
  const form = new FormData();
  for (const file of files) form.append('files', file, file.name);
  return form;
}

export function createWorkspaceImportApi(apiClient: ApiClient): WorkspaceImportApi {
  return {
    async preview(files, signal) {
      let result;
      try {
        result = await apiClient.POST('/api/v1/imports/preview', {
          body: { files: files as unknown as string[] },
          bodySerializer: () => multipart(files),
          ...(signal === undefined ? {} : { signal }),
        });
      } catch {
        signal?.throwIfAborted();
        throw new Error('无法预览导入内容，请重试。');
      }
      signal?.throwIfAborted();
      if (result.data === undefined) throw problem(result.error, '无法预览导入内容，请重试。');
      return result.data;
    },
    async importWorkspace(files) {
      let result;
      try {
        result = await apiClient.POST('/api/v1/imports/workspace', {
          body: { files: files as unknown as string[] },
          bodySerializer: () => multipart(files),
        });
      } catch {
        throw new ImportOutcomeUnknownError();
      }
      if (result.response.status >= 500) throw new ImportOutcomeUnknownError();
      if (result.data === undefined) throw problem(result.error, '导入失败，请检查文件后重试。');
      return result.data;
    },
  };
}
