import { BackendApiError, type BackendComponents, backendData, createBackendClient } from '@dontskb/api-client';
import type { EditorDocument } from '@dontskb/editor';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useBackendClient } from '../../app/providers';
import { queryKeys } from '../../app/query-keys';
import { authSession } from '../auth/auth-client';
import { getDraftAccount } from '../auth/draft-account';
import type { DocumentSnapshot, DocumentTreeItem } from './document-contract';
import { documentMutations, useDocumentMutationPending } from './editing/document-mutations';
import type { DocumentSaveApi, DocumentUpdate, DocumentUpdateResult } from './editing/save-controller';
import type { Backlink, BacklinksApi } from './references/use-backlinks';

export type { DocumentSnapshot } from './document-contract';

export class DocumentCreationRejectedError extends Error {
  readonly definitive = true;
}
export interface CreateDocumentInput {
  operationId?: string;
  title: string;
  content: EditorDocument;
  parentId?: string | null;
  position?: number;
}
export interface MoveDocumentInput {
  documentId: string;
  targetParentId: string | null;
  beforeDocumentId: string | null;
}
export type MoveDocumentResult = readonly DocumentTreeItem[];
export interface DocumentApi extends DocumentSaveApi, BacklinksApi {
  creationScope?(): Promise<{ accountId: string; isCurrent: () => boolean }>;
  getDocument(documentId: string, signal?: AbortSignal): Promise<DocumentSnapshot>;
  createDocument(input: CreateDocumentInput): Promise<DocumentSnapshot>;
  listDocumentTree(): Promise<readonly DocumentTreeItem[]>;
  moveDocument(input: MoveDocumentInput): Promise<MoveDocumentResult>;
}
type ApiClient = ReturnType<typeof createBackendClient>;

function treeItems(nodes: BackendComponents['schemas']['DocumentTreeNode'][]): DocumentTreeItem[] {
  return nodes.map(node => ({
    id: node.id,
    title: node.title,
    parentId: node.parentId,
    position: node.position,
    sortOrder: String(node.position).padStart(8, '0'),
    manualSortOrder: true,
  }));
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
      const [result, { toDocumentSnapshot }] = await Promise.all([
        apiClient.GET('/api/v1/documents/{id}', {
          ...(signal === undefined ? {} : { signal }),
          params: { path: { id: documentId } },
        }),
        import('./document-contract'),
      ]);
      if (result.response.status === 404) throw new DocumentNotFoundError();
      return toDocumentSnapshot(backendData(result));
    },
    async updateDocument({ documentId, baseRevision, content, title }: DocumentUpdate): Promise<DocumentUpdateResult> {
      if (title === undefined) throw new Error('整篇保存需要同一编辑快照的标题。');
      const { nativeContent } = await import('./document-contract');
      const result = await apiClient.PUT('/api/v1/documents/{id}', {
        params: { path: { id: documentId } },
        body: { baseRevision, title, content: nativeContent(content) },
      });
      if (result.response.status === 409) {
        const { DocumentConflictError } = await import('./editing/save-controller');
        throw new DocumentConflictError();
      }
      return { revision: backendData(result).revision };
    },
    async createDocument({ title, content, parentId, operationId, position }) {
      const { nativeContent, toDocumentSnapshot } = await import('./document-contract');
      const result = await apiClient.POST('/api/v1/documents', {
        body: {
          title,
          content: nativeContent(content),
          ...(operationId === undefined ? {} : { operationId }),
          ...(parentId === undefined ? {} : { parentId }),
          ...(position === undefined ? {} : { position }),
        },
      });
      if (
        !result.response.ok &&
        result.response.status >= 400 &&
        result.response.status < 500 &&
        ![408, 429].includes(result.response.status)
      ) {
        try {
          backendData(result);
        } catch (error) {
          if (error instanceof BackendApiError) throw new DocumentCreationRejectedError(error.desc);
          throw error;
        }
      }
      return toDocumentSnapshot(backendData(result));
    },
    async listDocumentTree() {
      return treeItems(backendData(await apiClient.GET('/api/v1/document-tree')));
    },
    async listBacklinks(documentId): Promise<readonly Backlink[]> {
      const links = backendData(
        await apiClient.GET('/api/v1/documents/{id}/backlinks', { params: { path: { id: documentId } } }),
      );
      return links.map(link => ({ ...link, targetBlockId: link.targetBlockId ?? null }));
    },
    async moveDocument({ documentId, targetParentId, beforeDocumentId }) {
      // Resolve the UI's before-id gesture against the latest real server siblings.
      const current = backendData(await apiClient.GET('/api/v1/document-tree'));
      const siblings = current
        .filter(node => node.parentId === targetParentId && node.id !== documentId)
        .sort((a, b) => a.position - b.position);
      const position =
        beforeDocumentId === null ? siblings.length : siblings.findIndex(node => node.id === beforeDocumentId);
      if (position < 0) throw new DocumentMoveConflictError();
      const result = await apiClient.PUT('/api/v1/document-tree/{id}/position', {
        params: { path: { id: documentId } },
        body: { parentId: targetParentId, position },
      });
      return treeItems(backendData(result));
    },
  };
}
export function useDocumentApi(providedApi?: DocumentApi): DocumentApi {
  const apiClient = useBackendClient();
  const defaultApi = useMemo(() => createDocumentApi(apiClient), [apiClient]);
  return providedApi ?? defaultApi;
}

export function useDocument(documentId: string, api: DocumentApi) {
  const queryClient = useQueryClient();
  const mutations = documentMutations(queryClient);
  const mutationPending = useDocumentMutationPending(documentId);
  const configuredStaleTime = queryClient.getDefaultOptions().queries?.staleTime;
  const staleTime = typeof configuredStaleTime === 'number' ? configuredStaleTime : 30_000;
  const {
    data: document,
    isPending,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.documents.detail(documentId),
    staleTime,
    refetchOnMount: staleTime === Number.POSITIVE_INFINITY ? false : 'always',
    enabled: !mutationPending,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    queryFn: async ({ signal }) => {
      await mutations.wait(documentId);
      if (signal.aborted) throw new DOMException('Document request cancelled', 'AbortError');
      return api.getDocument(documentId, signal);
    },
  });
  const reload = useCallback(async () => {
    const result = await refetch();
    if (!result.isSuccess || result.data === undefined) {
      throw result.error ?? new Error('The document could not be reloaded.');
    }
    return result.data;
  }, [refetch]);
  return { document, isPending, error, mutationPending, reload };
}
