import { createApiClient } from '@dontskb/api-client';
import {
  type ContentSchemaVersion,
  CURRENT_CONTENT_SCHEMA_VERSION,
  type EditorDocument,
  parseVersionedDocument,
} from '@dontskb/editor';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useApiClient } from '../../app/providers';
import { authSession } from '../auth/auth-client';
import { getDraftAccount } from '../auth/draft-account';
import { queryKeys } from '../../app/query-keys';
import type { DocumentTreeItem } from '../workspace/document-tree';
import { documentMutations, useDocumentMutationPending } from './document-mutations';
import {
  DocumentConflictError,
  type DocumentSaveApi,
  type DocumentUpdate,
  type DocumentUpdateResult,
} from './save-controller';
import type { Backlink, BacklinksApi } from './use-backlinks';

export interface DocumentSnapshot {
  id: string;
  workspaceId: string;
  title: string;
  content: EditorDocument;
  contentSchemaVersion: ContentSchemaVersion;
  revision: number;
  updatedAt: string;
}

export class DocumentCreationRejectedError extends Error {
  readonly definitive = true;
}

export interface CreateDocumentInput {
  operationId?: string;
  title: string;
  content: EditorDocument;
  parentId?: string | null;
}

export interface MoveDocumentInput {
  documentId: string;
  baseRevision: number;
  targetParentId: string | null;
  beforeDocumentId: string | null;
}

export type MoveDocumentResult = DocumentSnapshot & DocumentTreeItem;

export interface DocumentApi extends DocumentSaveApi, BacklinksApi {
  /** Supplied APIs may inject a synthetic account for isolated fixtures. */
  creationScope?(): Promise<{ accountId: string; isCurrent: () => boolean }>;
  getDocument(documentId: string, signal?: AbortSignal): Promise<DocumentSnapshot>;
  createDocument(input: CreateDocumentInput): Promise<DocumentSnapshot>;
  listDocumentTree(): Promise<readonly DocumentTreeItem[]>;
  moveDocument(input: MoveDocumentInput): Promise<MoveDocumentResult>;
}

type ApiClient = ReturnType<typeof createApiClient>;

function requestError(error: unknown): Error {
  if (typeof error === 'object' && error !== null && 'detail' in error && typeof error.detail === 'string') {
    return new Error(error.detail);
  }
  return new Error('The document request failed.');
}

function toDocumentSnapshot(document: {
  id: string;
  workspaceId: string;
  title: string;
  content: Record<string, unknown>;
  contentSchemaVersion: number;
  revision: number;
  updatedAt: string;
}): DocumentSnapshot {
  return {
    id: document.id,
    workspaceId: document.workspaceId,
    title: document.title,
    content: parseVersionedDocument(document.content, document.contentSchemaVersion),
    contentSchemaVersion: document.contentSchemaVersion as ContentSchemaVersion,
    revision: document.revision,
    updatedAt: document.updatedAt,
  };
}

function toDocumentTreeItem(document: {
  id: string;
  workspaceId: string;
  title: string;
  parentId: string | null;
  sortOrder: string;
  manualSortOrder: boolean;
  revision: number;
}): DocumentTreeItem {
  return {
    id: document.id,
    workspaceId: document.workspaceId,
    title: document.title,
    parentId: document.parentId,
    sortOrder: document.sortOrder,
    manualSortOrder: document.manualSortOrder,
    revision: document.revision,
  };
}

export class DocumentMoveConflictError extends Error {
  constructor() {
    super('The document position conflicts with the server.');
    this.name = 'DocumentMoveConflictError';
  }
}

export class DocumentNotFoundError extends Error {
  constructor() {
    super('The document was not found.');
    this.name = 'DocumentNotFoundError';
  }
}

export function createDocumentApi(apiClient: ApiClient): DocumentApi {
  return {
    async creationScope() {
      const isCurrent = authSession.createSessionGuard();
      const accountId = await getDraftAccount();
      if (!isCurrent()) throw new Error('账号会话已改变，请重试。');
      return { accountId, isCurrent };
    },
    async getDocument(documentId, signal) {
      const { data, error, response } = await apiClient.GET('/api/v1/documents/{id}', {
        ...(signal === undefined ? {} : { signal }),
        params: { path: { id: documentId } },
      });
      if (response.status === 404) {
        throw new DocumentNotFoundError();
      }
      if (data === undefined) {
        throw requestError(error);
      }
      return toDocumentSnapshot(data);
    },

    async updateDocument({ documentId, baseRevision, content, title }: DocumentUpdate): Promise<DocumentUpdateResult> {
      const { data, error, response } = await apiClient.PATCH('/api/v1/documents/{id}', {
        params: { path: { id: documentId } },
        body: {
          baseRevision,
          content,
          contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
          ...(title === undefined ? {} : { title }),
        },
      });
      if (response.status === 409) {
        throw new DocumentConflictError();
      }
      if (data === undefined) {
        throw requestError(error);
      }
      return { revision: data.revision };
    },

    async createDocument({ title, content, parentId, operationId }) {
      const { data, error, response } = await apiClient.POST('/api/v1/documents', {
        body: {
          title,
          content,
          ...(operationId === undefined ? {} : { operationId }),
          contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
          ...(parentId === undefined ? {} : { parentId }),
        },
      });
      if (data === undefined) {
        const problem = requestError(error);
        if (response.status >= 400 && response.status < 500) throw new DocumentCreationRejectedError(problem.message);
        throw problem;
      }
      return toDocumentSnapshot(data);
    },

    async listDocumentTree() {
      const { data, error } = await apiClient.GET('/api/v1/documents/tree');
      if (data === undefined) {
        throw requestError(error);
      }
      return data.items.map(toDocumentTreeItem);
    },

    async listBacklinks(documentId): Promise<readonly Backlink[]> {
      const { data, error } = await apiClient.GET('/api/v1/documents/{id}/backlinks', {
        params: { path: { id: documentId } },
      });
      if (data === undefined) {
        throw requestError(error);
      }
      return data.items;
    },

    async moveDocument({ documentId, baseRevision, targetParentId, beforeDocumentId }) {
      const { data, error, response } = await apiClient.POST('/api/v1/documents/{id}/move', {
        params: { path: { id: documentId } },
        body: { baseRevision, targetParentId, beforeDocumentId },
      });
      if (response.status === 409) {
        throw new DocumentMoveConflictError();
      }
      if (data === undefined) {
        throw requestError(error);
      }
      return { ...toDocumentSnapshot(data), ...toDocumentTreeItem(data) };
    },
  };
}

export function useDocumentApi(providedApi?: DocumentApi): DocumentApi {
  const apiClient = useApiClient();
  const defaultApi = useMemo(() => createDocumentApi(apiClient), [apiClient]);
  return providedApi ?? defaultApi;
}

export function useDocument(documentId: string, api: DocumentApi) {
  const queryClient = useQueryClient();
  const mutations = documentMutations(queryClient);
  const pending = useDocumentMutationPending(documentId);
  const configuredStaleTime = queryClient.getDefaultOptions().queries?.staleTime;
  const staleTime = typeof configuredStaleTime === 'number' ? configuredStaleTime : 30_000;
  return useQuery({
    queryKey: queryKeys.documents.detail(documentId),
    staleTime,
    refetchOnMount: staleTime === Number.POSITIVE_INFINITY ? false : 'always',
    enabled: !pending,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    queryFn: async ({ signal }) => {
      await mutations.wait(documentId);
      if (signal.aborted) throw new DOMException('Document request cancelled', 'AbortError');
      return api.getDocument(documentId, signal);
    },
  });
}
