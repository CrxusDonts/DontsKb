import { createApiClient } from '@dontskb/api-client';
import { parseEditorDocument, type EditorDocument } from '@dontskb/editor';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useApiClient } from '../../app/providers';
import {
  DocumentConflictError,
  type DocumentSaveApi,
  type DocumentUpdate,
  type DocumentUpdateResult,
} from './save-controller';

export interface DocumentSnapshot {
  id: string;
  title: string;
  content: EditorDocument;
  revision: number;
  updatedAt: string;
}

export interface CreateDocumentInput {
  title: string;
  content: EditorDocument;
}

export interface DocumentApi extends DocumentSaveApi {
  getDocument(documentId: string): Promise<DocumentSnapshot>;
  createDocument(input: CreateDocumentInput): Promise<DocumentSnapshot>;
}

type ApiClient = ReturnType<typeof createApiClient>;

function requestError(error: unknown): Error {
  if (
    typeof error === 'object'
    && error !== null
    && 'detail' in error
    && typeof error.detail === 'string'
  ) {
    return new Error(error.detail);
  }
  return new Error('The document request failed.');
}

function toDocumentSnapshot(document: {
  id: string;
  title: string;
  content: Record<string, unknown>;
  revision: number;
  updatedAt: string;
}): DocumentSnapshot {
  return {
    id: document.id,
    title: document.title,
    content: parseEditorDocument(document.content),
    revision: document.revision,
    updatedAt: document.updatedAt,
  };
}

export function createDocumentApi(apiClient: ApiClient): DocumentApi {
  return {
    async getDocument(documentId) {
      const { data, error } = await apiClient.GET('/api/v1/documents/{id}', {
        params: { path: { id: documentId } },
      });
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

    async createDocument({ title, content }) {
      const { data, error } = await apiClient.POST('/api/v1/documents', {
        body: { title, content },
      });
      if (data === undefined) {
        throw requestError(error);
      }
      return toDocumentSnapshot(data);
    },
  };
}

export function useDocumentApi(providedApi?: DocumentApi): DocumentApi {
  const apiClient = useApiClient();
  const defaultApi = useMemo(() => createDocumentApi(apiClient), [apiClient]);
  return providedApi ?? defaultApi;
}

export function useDocument(documentId: string, api: DocumentApi) {
  return useQuery({
    queryKey: ['document', documentId],
    queryFn: () => api.getDocument(documentId),
  });
}
