import {
  BackendApiError,
  type BackendComponents,
  backendData,
  type components,
  type createBackendClient,
} from '@dontskb/api-client';
import type { EditorDocument } from '@dontskb/editor';
import { capturePreviewContent, createCaptureDocumentApi } from './capture-document-api';

type Schemas = BackendComponents['schemas'];
export type BatchInput = {
  clientOperationId: string;
  items: Schemas['CaptureSelection'][];
  action: 'archive' | 'restore' | 'link';
  documentId?: string;
};
export type MergeInput = {
  clientOperationId: string;
  items: Schemas['CaptureSelection'][];
  title: string;
  parentId: string | null;
};
export type MergePreview = MergeInput & {
  digest: string;
  content?: EditorDocument;
  markdown?: string;
  mode?: 'create' | 'append';
};
export type MergeReceipt = {
  clientOperationId: string;
  items: { id: string; revision: number; organizationState: 'pending' | 'organized' | 'archived' }[];
  documentId: string;
  webPath: string;
};
/** Deferred Agent UI only; no Java endpoint is pretended to support suggestions. */
export type Suggestion = components['schemas']['CaptureSuggestionDto'];
export class CaptureWorkflowRejected extends Error {}
export class CaptureWorkflowConflict extends Error {}
export interface CaptureWorkflowApi {
  pages(): Promise<{ id: string; title: string }[]>;
  batch(input: BatchInput): Promise<{ clientOperationId: string; items: MergeReceipt['items'] }>;
  preview(input: MergeInput): Promise<MergePreview>;
  appendPreview?(input: {
    clientOperationId: string;
    items: Schemas['CaptureSelection'][];
    targetDocumentId: string;
  }): Promise<MergePreview>;
  confirm(preview: MergePreview): Promise<MergeReceipt>;
  suggest(id: string): Promise<Suggestion>;
  suggestion(id: string): Promise<Suggestion>;
  adopt(id: string): Promise<MergePreview>;
  cancel(id: string): Promise<Suggestion>;
}
export function createCaptureWorkflowApi(client: ReturnType<typeof createBackendClient>): CaptureWorkflowApi {
  const read = async <T>(request: Promise<{ data?: T; error?: unknown; response: Response }>) => {
    const result = await request;
    if (result.response.status === 409) throw new CaptureWorkflowConflict('卡片或页面已变化，请刷新后重新选择并预览。');
    try {
      return backendData(result);
    } catch (error) {
      if (result.response.status >= 400 && result.response.status < 500 && ![408, 429].includes(result.response.status))
        throw new CaptureWorkflowRejected(error instanceof BackendApiError ? error.desc : '操作被拒绝，请重新读取。');
      throw error;
    }
  };
  const agentUnavailable = async (): Promise<never> => {
    throw new CaptureWorkflowRejected('Agent 功能尚未启用，原始材料保持不变。');
  };
  return {
    pages: createCaptureDocumentApi(client).pages,
    async batch(input) {
      const body: Schemas['CaptureBatchRequest'] =
        input.action === 'link'
          ? {
              clientOperationId: input.clientOperationId,
              items: input.items,
              action: 'link',
              documentIds: input.documentId ? [input.documentId] : [],
            }
          : {
              clientOperationId: input.clientOperationId,
              items: input.items,
              action: input.action === 'restore' ? 'unarchive' : 'archive',
            };
      return read(client.POST('/api/v1/captures/batch', { body }));
    },
    async preview(input) {
      const value = await read(
        client.POST('/api/v1/captures/document-previews', { body: { ...input, mode: 'create' } }),
      );
      return {
        clientOperationId: value.id,
        items: value.items,
        title: value.title,
        parentId: value.parentId,
        digest: value.digest,
        content: capturePreviewContent(value),
      };
    },
    async appendPreview(input) {
      const target = await read(
        client.GET('/api/v1/documents/{id}', { params: { path: { id: input.targetDocumentId } } }),
      );
      const value = await read(
        client.POST('/api/v1/captures/document-previews', {
          body: { ...input, mode: 'append', targetBaseRevision: target.revision },
        }),
      );
      return {
        clientOperationId: value.id,
        items: value.items,
        title: value.title,
        parentId: value.parentId,
        digest: value.digest,
        mode: 'append',
        content: capturePreviewContent(value),
      };
    },
    async confirm(preview) {
      const value = await read(
        client.POST('/api/v1/captures/document-previews/{id}/confirm', {
          params: { path: { id: preview.clientOperationId } },
          body: { digest: preview.digest },
        }),
      );
      return { ...value, clientOperationId: preview.clientOperationId, webPath: `/documents/${value.documentId}` };
    },
    suggest: agentUnavailable,
    suggestion: agentUnavailable,
    adopt: agentUnavailable,
    cancel: agentUnavailable,
  };
}
