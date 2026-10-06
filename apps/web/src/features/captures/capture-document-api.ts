import { pagePaths } from '../../ui/page-paths';
import type { components, createApiClient } from '@dontskb/api-client';
export type DocumentPreview = components['schemas']['CaptureDocumentPreviewDto'];
export type DocumentReceipt = components['schemas']['CaptureDocumentReceiptDto'];
export type DocumentLink = components['schemas']['CaptureDocumentLinkDto'];
export interface CaptureDocumentApi {
  pages(): Promise<{ id: string; title: string }[]>;
  preview(id: string, input: components['schemas']['PreviewCaptureDocumentDto']): Promise<DocumentPreview>;
  create(id: string, preview: DocumentPreview): Promise<DocumentReceipt>;
  link(id: string, documentIds: string[]): Promise<DocumentLink[]>;
  unlink(id: string, documentId: string): Promise<DocumentLink[]>;
}
export class DocumentPreviewConflict extends Error {}
export class DocumentCreateUnknown extends Error {}
class DocumentCreateRejected extends Error {}
function unwrap<T>(result: { data?: T; response: Response }): T {
  if (result.response.status === 409) throw new DocumentPreviewConflict('卡片或目标页面已变化，请重新生成预览。');
  if (result.data === undefined) throw new Error('操作失败，请重试。');
  return result.data;
}
export function createCaptureDocumentApi(client: ReturnType<typeof createApiClient>): CaptureDocumentApi {
  return {
    async pages() {
      return pagePaths(unwrap(await client.GET('/api/v1/documents/tree')).items);
    },
    async preview(id, body) {
      return unwrap(await client.POST('/api/v1/captures/{id}/document-preview', { params: { path: { id } }, body }));
    },
    async create(id, preview) {
      try {
        const result = await client.POST('/api/v1/captures/{id}/create-document', {
          params: { path: { id } },
          body: {
            baseRevision: preview.captureRevision,
            title: preview.title,
            markdown: preview.markdown,
            parentId: preview.parentId,
            digest: preview.digest,
            clientOperationId: preview.clientOperationId,
          },
        });
        if (result.response.status === 409)
          throw new DocumentPreviewConflict('预览已失效或过期，请重新生成后再创建页面。');
        if (
          !result.data &&
          result.response.status >= 400 &&
          result.response.status < 500 &&
          result.response.status !== 408
        )
          throw new DocumentCreateRejected('创建被拒绝，请检查权限或重新加载卡片。');
        if (!result.data) throw new DocumentCreateUnknown('尚未确认创建结果，请用同一预览重试。');
        return result.data;
      } catch (error) {
        if (error instanceof DocumentPreviewConflict || error instanceof DocumentCreateRejected) throw error;
        throw new DocumentCreateUnknown('尚未确认创建结果，请用同一预览重试。');
      }
    },
    async link(id, documentIds) {
      return unwrap(
        await client.POST('/api/v1/captures/{id}/document-links', { params: { path: { id } }, body: { documentIds } }),
      );
    },
    async unlink(id, documentId) {
      return unwrap(
        await client.DELETE('/api/v1/captures/{id}/document-links/{documentId}', {
          params: { path: { id, documentId } },
        }),
      );
    },
  };
}
