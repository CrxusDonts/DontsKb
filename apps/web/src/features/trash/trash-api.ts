import { createApiClient, type components } from '@dontskb/api-client';

type ApiClient = ReturnType<typeof createApiClient>;

export type TrashedDocument = components['schemas']['TrashedDocumentTreeItemDto'];

export interface TrashApi {
  list(signal?: AbortSignal): Promise<readonly TrashedDocument[]>;
  trash(documentId: string, baseRevision: number): Promise<{ revision: number }>;
  restore(documentId: string, baseRevision: number): Promise<{ revision: number }>;
}

function requestError(error: unknown, fallback: string): Error {
  if (typeof error === 'object' && error !== null && 'detail' in error && typeof error.detail === 'string') {
    return new Error(error.detail);
  }
  return new Error(fallback);
}

export function createTrashApi(apiClient: ApiClient): TrashApi {
  return {
    async list(signal) {
      const { data, error } = await apiClient.GET('/api/v1/documents/trash', {
        ...(signal === undefined ? {} : { signal }),
      });
      if (data === undefined) throw requestError(error, '无法加载回收站，请重试。');
      return data;
    },
    async trash(documentId, baseRevision) {
      const { data, error } = await apiClient.POST('/api/v1/documents/{id}/trash', {
        params: { path: { id: documentId } },
        body: { baseRevision },
      });
      if (data === undefined) throw requestError(error, '无法将页面移入回收站，请重试。');
      return data;
    },
    async restore(documentId, baseRevision) {
      const { data, error } = await apiClient.POST('/api/v1/documents/{id}/restore', {
        params: { path: { id: documentId } },
        body: { baseRevision },
      });
      if (data === undefined) throw requestError(error, '无法恢复页面，请重试。');
      return data;
    },
  };
}
