import { createApiClient, type components } from '@dontskb/api-client';
import { parseVersionedDocument, type ContentSchemaVersion, type EditorDocument } from '@dontskb/editor';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';

import { useApiClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { DocumentConflictError } from './save-controller';
import type { DocumentSnapshot } from './use-document';

type VersionMetadataDto = components['schemas']['DocumentVersionMetadataDto'];
export type DocumentVersionReason = VersionMetadataDto['reason'];

export interface DocumentVersionMetadata {
  id: string;
  documentId: string;
  revision: number;
  contentSchemaVersion: ContentSchemaVersion;
  title: string;
  actorId: string;
  source: VersionMetadataDto['source'];
  reason: DocumentVersionReason;
  summary: string;
  createdAt: string;
}

export interface DocumentVersionSnapshot extends DocumentVersionMetadata {
  content: EditorDocument;
}

export interface DocumentVersionApi {
  list(
    documentId: string,
    options: { cursor?: string; limit: number },
  ): Promise<{
    items: readonly DocumentVersionMetadata[];
    nextCursor: string | null;
  }>;
  get(documentId: string, versionId: string): Promise<DocumentVersionSnapshot>;
  checkpoint(documentId: string, baseRevision: number): Promise<DocumentVersionMetadata>;
  restore(documentId: string, versionId: string, baseRevision: number): Promise<DocumentSnapshot>;
}

type ApiClient = ReturnType<typeof createApiClient>;

function requestError(error: unknown): Error {
  if (typeof error === 'object' && error !== null && 'detail' in error && typeof error.detail === 'string') {
    return new Error(error.detail);
  }
  return new Error('The version request failed.');
}

function toSnapshot(value: {
  id: string;
  workspaceId: string;
  title: string;
  content: Record<string, unknown>;
  contentSchemaVersion: number;
  revision: number;
  updatedAt: string;
}): DocumentSnapshot {
  return {
    ...value,
    content: parseVersionedDocument(value.content, value.contentSchemaVersion),
    contentSchemaVersion: value.contentSchemaVersion as ContentSchemaVersion,
  };
}

export function createDocumentVersionApi(apiClient: ApiClient): DocumentVersionApi {
  return {
    async list(documentId, { cursor, limit }) {
      const { data, error } = await apiClient.GET('/api/v1/documents/{id}/versions', {
        params: {
          path: { id: documentId },
          query: { limit, ...(cursor === undefined ? {} : { cursor }) },
        },
      });
      if (data === undefined) throw requestError(error);
      return data;
    },
    async get(documentId, versionId) {
      const { data, error } = await apiClient.GET('/api/v1/documents/{id}/versions/{versionId}', {
        params: { path: { id: documentId, versionId } },
      });
      if (data === undefined) throw requestError(error);
      return {
        ...data,
        content: parseVersionedDocument(data.content, data.contentSchemaVersion),
        contentSchemaVersion: data.contentSchemaVersion as ContentSchemaVersion,
      };
    },
    async checkpoint(documentId, baseRevision) {
      const { data, error, response } = await apiClient.POST('/api/v1/documents/{id}/versions', {
        params: { path: { id: documentId } },
        body: { baseRevision },
      });
      if (response.status === 409) throw new DocumentConflictError();
      if (data === undefined) throw requestError(error);
      return data;
    },
    async restore(documentId, versionId, baseRevision) {
      const { data, error, response } = await apiClient.POST('/api/v1/documents/{id}/versions/{versionId}/restore', {
        params: { path: { id: documentId, versionId } },
        body: { baseRevision },
      });
      if (response.status === 409) throw new DocumentConflictError();
      if (data === undefined) throw requestError(error);
      return toSnapshot(data);
    },
  };
}

export function useDocumentVersionApi(providedApi?: DocumentVersionApi): DocumentVersionApi {
  const client = useApiClient();
  const defaultApi = useMemo(() => createDocumentVersionApi(client), [client]);
  return providedApi ?? defaultApi;
}

export const documentVersionsQueryKey = (documentId: string) => queryKeys.documents.versions(documentId);

export function useDocumentVersions(documentId: string, api: DocumentVersionApi) {
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const list = useInfiniteQuery({
    queryKey: documentVersionsQueryKey(documentId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.list(documentId, { limit: 20, ...(pageParam === undefined ? {} : { cursor: pageParam }) }),
    getNextPageParam: page => page.nextCursor ?? undefined,
  });
  const items = list.data?.pages.flatMap(page => page.items) ?? [];

  useEffect(() => {
    if (selectedId === undefined && items[0] !== undefined) setSelectedId(items[0].id);
  }, [items, selectedId]);

  const selected = useQuery({
    queryKey: queryKeys.documents.version(documentId, selectedId),
    enabled: selectedId !== undefined,
    queryFn: () => api.get(documentId, selectedId!),
  });

  return { list, items, selectedId, select: setSelectedId, selected };
}
