import { backendData, createBackendClient } from '@dontskb/api-client';
import { type ContentSchemaVersion, type EditorDocument, parseEditorDocument } from '@dontskb/editor';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { DocumentConflictError } from './save-controller';
import { type DocumentSnapshot, toDocumentSnapshot } from './use-document';

export type DocumentVersionReason =
  | 'initial'
  | 'interval'
  | 'checkpoint'
  | 'before-restore'
  | 'restore'
  | 'before-change'
  | 'change';
export interface DocumentVersionMetadata {
  revision: number;
  title: string;
  contentSchemaVersion: ContentSchemaVersion;
  savedAt?: string;
  checkpointedAt?: string;
  summary?: string;
  /** Compatibility for injected historical UI fixtures; Java responses have no version UUID or actor metadata. */
  id?: string;
  documentId: string;
  actorId?: string;
  source?: 'web' | 'cli' | 'agent' | 'import';
  reason?: DocumentVersionReason | undefined;
  createdAt?: string;
}
export interface DocumentVersionSnapshot extends DocumentVersionMetadata {
  documentId: string;
  content: EditorDocument;
}
export interface DocumentVersionApi {
  list(
    documentId: string,
    options: { cursor?: string; limit: number },
  ): Promise<{ items: readonly DocumentVersionMetadata[]; nextCursor: string | null }>;
  get(documentId: string, revision: string): Promise<DocumentVersionSnapshot>;
  checkpoint(documentId: string, baseRevision: number): Promise<DocumentVersionMetadata>;
  restore(documentId: string, revision: string, baseRevision: number): Promise<DocumentSnapshot>;
}
export function documentVersionKey(version: DocumentVersionMetadata): string {
  return version.id ?? String(version.revision);
}
function revisionNumber(value: string): number {
  if (!/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error('历史修订号无效。');
  return Number(value);
}
export function createDocumentVersionApi(apiClient: ReturnType<typeof createBackendClient>): DocumentVersionApi {
  return {
    async list(documentId, { cursor, limit }) {
      const page = backendData(
        await apiClient.GET('/api/v1/documents/{id}/versions', {
          params: { path: { id: documentId }, query: { limit, ...(cursor === undefined ? {} : { cursor }) } },
        }),
      );
      return { ...page, items: page.items.map(entry => ({ ...entry, documentId })) };
    },
    async get(documentId, revision) {
      const snapshot = backendData(
        await apiClient.GET('/api/v1/documents/{id}/versions/{revision}', {
          params: { path: { id: documentId, revision: revisionNumber(revision) } },
        }),
      );
      if (snapshot.content.schemaVersion !== 4) throw new Error('该历史正文版本尚未接入当前编辑器，请保留原文。');
      return {
        ...snapshot,
        contentSchemaVersion: snapshot.content.schemaVersion,
        content: parseEditorDocument(snapshot.content.editor),
      };
    },
    async checkpoint(documentId, baseRevision) {
      const result = await apiClient.POST('/api/v1/documents/{id}/versions', {
        params: { path: { id: documentId } },
        body: { baseRevision },
      });
      if (result.response.status === 409) throw new DocumentConflictError();
      return { ...backendData(result), documentId };
    },
    async restore(documentId, revision, baseRevision) {
      const result = await apiClient.POST('/api/v1/documents/{id}/versions/{revision}/restore', {
        params: { path: { id: documentId, revision: revisionNumber(revision) } },
        body: { baseRevision },
      });
      if (result.response.status === 409) throw new DocumentConflictError();
      return toDocumentSnapshot(backendData(result));
    },
  };
}
export function useDocumentVersionApi(providedApi?: DocumentVersionApi): DocumentVersionApi {
  const client = useBackendClient();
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
    if (selectedId === undefined && items[0] !== undefined) setSelectedId(documentVersionKey(items[0]));
  }, [items, selectedId]);

  const selected = useQuery({
    queryKey: queryKeys.documents.version(documentId, selectedId),
    enabled: selectedId !== undefined,
    queryFn: () => api.get(documentId, selectedId!),
  });

  return { list, items, selectedId, select: setSelectedId, selected };
}
