import { type BackendComponents, backendData, createBackendClient } from '@dontskb/api-client';

export type TrashedDocument = BackendComponents['schemas']['TrashSummary'];
export interface TrashPage {
  items: readonly TrashedDocument[];
  total: number;
  page: number;
  pageSize: number;
}
export interface TrashApi {
  list(signal?: AbortSignal, options?: { page: number; pageSize: number }): Promise<TrashPage>;
  trash(documentId: string, baseRevision: number): Promise<{ revision: number }>;
  restore(documentId: string, baseRevision: number): Promise<{ revision: number }>;
}
export function createTrashApi(apiClient: ReturnType<typeof createBackendClient>): TrashApi {
  return {
    async list(signal, options = { page: 1, pageSize: 50 }) {
      return backendData(
        await apiClient.GET('/api/v1/trash', {
          params: { query: options },
          ...(signal === undefined ? {} : { signal }),
        }),
      );
    },
    async trash(documentId, baseRevision) {
      return backendData(
        await apiClient.POST('/api/v1/documents/{id}/trash', {
          params: { path: { id: documentId } },
          body: { baseRevision },
        }),
      );
    },
    async restore(documentId, baseRevision) {
      return backendData(
        await apiClient.POST('/api/v1/trash/{id}/restore', {
          params: { path: { id: documentId } },
          body: { baseRevision },
        }),
      );
    },
  };
}
