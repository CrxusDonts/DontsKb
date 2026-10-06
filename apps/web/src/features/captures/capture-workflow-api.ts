import type { components, createApiClient } from '@dontskb/api-client';
import { createCaptureDocumentApi } from './capture-document-api';
export type BatchInput = components['schemas']['CaptureBatchDto'];
export type MergeInput = components['schemas']['CaptureMergeDto'];
export type MergePreview = components['schemas']['CaptureMergePreviewDto'];
export type MergeReceipt = components['schemas']['CaptureMergeReceiptDto'];
export type Suggestion = components['schemas']['CaptureSuggestionDto'];
export class CaptureWorkflowRejected extends Error {}
export class CaptureWorkflowConflict extends Error {}
export interface CaptureWorkflowApi {
  pages(): Promise<{ id: string; title: string }[]>;
  batch(input: BatchInput): Promise<components['schemas']['CaptureBatchReceiptDto']>;
  preview(input: MergeInput): Promise<MergePreview>;
  confirm(preview: MergePreview): Promise<MergeReceipt>;
  suggest(id: string): Promise<Suggestion>;
  suggestion(id: string): Promise<Suggestion>;
  adopt(id: string): Promise<MergePreview>;
  cancel(id: string): Promise<Suggestion>;
}
function unwrap<T>({ data, response, error }: { data?: T; response: Response; error?: unknown }): T {
  if (response.status === 409) throw new CaptureWorkflowConflict('卡片或页面已变化，请刷新后重新选择并预览。');
  if (data === undefined && response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status))
    throw new CaptureWorkflowRejected(
      typeof error === 'object' && error !== null && 'detail' in error && typeof error.detail === 'string'
        ? error.detail
        : '操作被拒绝，请检查权限或设置后重试。',
    );
  if (data === undefined)
    throw new Error(
      typeof error === 'object' && error !== null && 'detail' in error && typeof error.detail === 'string'
        ? error.detail
        : '尚未确认操作结果，请重试同一操作。',
    );
  return data;
}
export function createCaptureWorkflowApi(client: ReturnType<typeof createApiClient>): CaptureWorkflowApi {
  return {
    pages: createCaptureDocumentApi(client).pages,
    async batch(body) {
      return unwrap(await client.POST('/api/v1/captures/batch', { body }));
    },
    async preview(body) {
      return unwrap(await client.POST('/api/v1/captures/merge-preview', { body }));
    },
    async confirm(preview) {
      return unwrap(
        await client.POST('/api/v1/captures/merge-confirm', {
          body: { clientOperationId: preview.clientOperationId, digest: preview.digest },
        }),
      );
    },
    async suggest(clientOperationId) {
      return unwrap(await client.POST('/api/v1/captures/organization-suggestions', { body: { clientOperationId } }));
    },
    async suggestion(id) {
      return unwrap(await client.GET('/api/v1/captures/organization-suggestions/{id}', { params: { path: { id } } }));
    },
    async adopt(id) {
      return unwrap(
        await client.POST('/api/v1/captures/organization-suggestions/{id}/adopt', { params: { path: { id } } }),
      );
    },
    async cancel(id) {
      return unwrap(
        await client.POST('/api/v1/captures/organization-suggestions/{id}/cancel', { params: { path: { id } } }),
      );
    },
  };
}
